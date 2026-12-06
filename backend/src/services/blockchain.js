import { readFileSync } from 'node:fs';
import { ethers } from 'ethers';
import { ChainUnavailableError, HttpError } from '../utils/errors.js';

const ABI = JSON.parse(readFileSync(new URL('../../abi/ChainAuth.json', import.meta.url), 'utf8'));

/** Rolet në kontratë: 0 = asnjë, 1 = student, 2 = profesor. */
export const ROLES = Object.freeze({ 1: 'STUDENT', 2: 'PROFESSOR' });

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`RPC timeout pas ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Pyet kontratën ChainAuth në Sepolia.
 * Çdo dështim RPC kthehet në ChainUnavailableError (503) — kurrë në "lejo".
 */
export class OnChainAuthService {
  constructor({ rpcUrl, contractAddress, chainId, rpcTimeoutMs = 8000, relayerPrivateKey = '' }) {
    this.mode = 'onchain';
    this.chainId = chainId;
    this.contractAddress = contractAddress;
    this.timeoutMs = rpcTimeoutMs;
    const network = ethers.Network.from(chainId);
    this.provider = new ethers.JsonRpcProvider(rpcUrl, network, { staticNetwork: network });
    this.contract = new ethers.Contract(contractAddress, ABI, this.provider);
    // Relayer-i (opsional) paguan gas-in e ankorimit. NUK është owner: nuk mund të ndryshojë role.
    this.canAnchor = Boolean(relayerPrivateKey);
    this.relayer = this.canAnchor ? new ethers.Wallet(relayerPrivateKey, this.provider) : null;
    this.writeContract = this.canAnchor ? new ethers.Contract(contractAddress, ABI, this.relayer) : null;
    this.txQueue = Promise.resolve(); // transaksionet e relayer-it shkojnë një nga një (nonce i saktë)
  }

  /** Ankoron hash-in e notës; kontrata vetë verifikon nënshkrimin dhe rolin e profesorit. */
  anchorGrade(digest, signature) {
    const run = async () => {
      try {
        const tx = await this.writeContract.anchorGrade(digest, signature);
        await withTimeout(tx.wait(1), 90_000);
        return { txHash: tx.hash, mock: false };
      } catch (err) {
        throw new HttpError(502, 'ANCHOR_FAILED', `Ankorimi on-chain dështoi: ${err.reason ?? err.shortMessage ?? err.message}`);
      }
    };
    const result = this.txQueue.then(run, run);
    this.txQueue = result.catch(() => {});
    return result;
  }

  /** { professor, anchoredAt (sekonda) } ose null nëse hash-i nuk është ankoruar. */
  async getAnchor(digest) {
    try {
      const [professor, anchoredAt] = await withTimeout(this.contract.getAnchor(digest), this.timeoutMs);
      return anchoredAt === 0n ? null : { professor: ethers.getAddress(professor), anchoredAt: Number(anchoredAt) };
    } catch (err) {
      throw new ChainUnavailableError(err);
    }
  }

  /** Kthen 'STUDENT', 'PROFESSOR' ose null (pa qasje). */
  async getRole(address) {
    try {
      const role = Number(await withTimeout(this.contract.getRole(address), this.timeoutMs));
      return ROLES[role] ?? null;
    } catch (err) {
      throw new ChainUnavailableError(err);
    }
  }

  /** Kontroll në nisje: rrjeti i saktë dhe kod i publikuar në adresën e kontratës. */
  async verifyDeployment() {
    const net = await withTimeout(this.provider.send('eth_chainId', []), this.timeoutMs);
    if (Number(net) !== this.chainId) {
      throw new Error(`RPC_URL tregon Chain ID ${Number(net)}, por pritej ${this.chainId}.`);
    }
    const code = await withTimeout(this.provider.getCode(this.contractAddress), this.timeoutMs);
    if (!code || code === '0x') {
      throw new Error(`Nuk ka kontratë të publikuar në ${this.contractAddress} (Chain ID ${this.chainId}).`);
    }
  }

  async close() {
    this.provider.destroy();
  }
}

/**
 * Kontrata e simuluar në memorie (MOCK_CHAIN=true): të njëjtat rregulla si ChainAuth.sol.
 * Për demo lokale para publikimit në Remix dhe për testet.
 */
export class MockChainAuth {
  constructor({ students = [], professors = [] } = {}) {
    this.mode = 'mock';
    this.canAnchor = true;
    this.roles = new Map();
    this.anchors = new Map(); // digest => { professor, anchoredAt }
    for (const a of students) this.setRole(a, 'STUDENT');
    for (const a of professors) this.setRole(a, 'PROFESSOR');
  }

  async getRole(address) {
    return this.roles.get(ethers.getAddress(address)) ?? null;
  }

  /** Ekuivalenti i setRole() në kontratë. null = heq qasjen (Kill-Switch). */
  setRole(address, role) {
    const a = ethers.getAddress(address);
    if (role) this.roles.set(a, role);
    else this.roles.delete(a);
  }

  /** Njëlloj si kontrata: rikuperon nënshkruesin nga digest-i dhe kërkon rol profesori. */
  async anchorGrade(digest, signature) {
    let signer;
    try {
      signer = ethers.recoverAddress(digest, signature);
    } catch {
      throw new HttpError(400, 'ANCHOR_REJECTED', 'Nënshkrim i pavlefshëm.');
    }
    if (this.roles.get(signer) !== 'PROFESSOR') throw new HttpError(403, 'ANCHOR_REJECTED', 'Nënshkruesi nuk është profesor.');
    if (this.anchors.has(digest)) throw new HttpError(409, 'ALREADY_ANCHORED', 'Ky hash është ankoruar tashmë.');
    const anchoredAt = Math.floor(Date.now() / 1000);
    this.anchors.set(digest, { professor: signer, anchoredAt });
    return { txHash: ethers.keccak256(ethers.concat([digest, ethers.toBeHex(anchoredAt, 8)])), mock: true };
  }

  async getAnchor(digest) {
    return this.anchors.get(digest) ?? null;
  }

  /** Rindërton ankorimet e ruajtura (mock jeton në memorie) pas rinisjes së serverit. */
  restoreAnchor(digest, professor, anchoredAt) {
    this.anchors.set(digest, { professor: ethers.getAddress(professor), anchoredAt: Math.floor(new Date(anchoredAt).getTime() / 1000) });
  }

  async verifyDeployment() {}
  async close() {}
}

export function createBlockchain(config) {
  if (config.mockChain) {
    return new MockChainAuth({ students: config.mockStudents, professors: config.mockProfessors });
  }
  return new OnChainAuthService(config);
}

import { readFileSync } from 'node:fs';
import { ethers } from 'ethers';
import { ChainUnavailableError } from '../utils/errors.js';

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
  constructor({ rpcUrl, contractAddress, chainId, rpcTimeoutMs = 8000 }) {
    this.mode = 'onchain';
    this.chainId = chainId;
    this.contractAddress = contractAddress;
    this.timeoutMs = rpcTimeoutMs;
    const network = ethers.Network.from(chainId);
    this.provider = new ethers.JsonRpcProvider(rpcUrl, network, { staticNetwork: network });
    this.contract = new ethers.Contract(contractAddress, ABI, this.provider);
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
    this.roles = new Map();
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

  async verifyDeployment() {}
  async close() {}
}

export function createBlockchain(config) {
  if (config.mockChain) {
    return new MockChainAuth({ students: config.mockStudents, professors: config.mockProfessors });
  }
  return new OnChainAuthService(config);
}

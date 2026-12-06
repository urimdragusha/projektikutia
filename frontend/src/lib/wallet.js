import { Wallet, getAddress, hexlify, toUtf8Bytes } from 'ethers';

export const SEPOLIA = {
  chainId: 11155111,
  hex: '0xaa36a7',
  params: {
    chainId: '0xaa36a7',
    chainName: 'Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'],
    blockExplorerUrls: ['https://sepolia.etherscan.io'],
  },
};

export const etherscanTx = (hash) => `https://sepolia.etherscan.io/tx/${hash}`;
export const etherscanAddress = (addr) => `https://sepolia.etherscan.io/address/${addr}`;

export class WalletError extends Error {}

/** Gjen MetaMask-un (edhe kur ka disa portofola të instaluar). */
export function getEthereum() {
  const eth = typeof window !== 'undefined' ? window.ethereum : undefined;
  if (!eth) return null;
  if (Array.isArray(eth.providers)) return eth.providers.find((p) => p.isMetaMask) ?? eth.providers[0];
  return eth;
}

function requireEthereum() {
  const eth = getEthereum();
  if (!eth) {
    throw new WalletError('MetaMask nuk u gjet. Instalo shtesën MetaMask (metamask.io) dhe rifresko faqen.');
  }
  return eth;
}

export function walletErrorMessage(err, context = 'kërkesën') {
  if (err instanceof WalletError) return err.message;
  const code = err?.code ?? err?.info?.error?.code ?? err?.error?.code;
  if (code === 4001 || code === 'ACTION_REJECTED') return `Përdoruesi refuzoi ${context} në MetaMask.`;
  if (code === -32002) return 'Një kërkesë MetaMask është tashmë në pritje. Hape MetaMask për ta përfunduar.';
  if (code === 4902) return 'Rrjeti Sepolia nuk është i shtuar në MetaMask.';
  return err?.shortMessage || err?.message || 'Gabim i panjohur nga portofoli.';
}

export async function connectWallet() {
  const eth = requireEthereum();
  const accounts = await eth.request({ method: 'eth_requestAccounts' });
  if (!accounts?.length) throw new WalletError('Asnjë llogari nuk u zgjodh në MetaMask.');
  return getAddress(accounts[0]);
}

/** Kërkon kalimin në Sepolia (dhe e shton rrjetin nëse mungon). */
export async function ensureSepolia() {
  const eth = requireEthereum();
  const current = await eth.request({ method: 'eth_chainId' });
  if (Number(current) === SEPOLIA.chainId) return;
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: SEPOLIA.hex }] });
  } catch (err) {
    const code = err?.code ?? err?.data?.originalError?.code;
    if (code === 4902) {
      await eth.request({ method: 'wallet_addEthereumChain', params: [SEPOLIA.params] });
    } else {
      throw err;
    }
  }
  const after = await eth.request({ method: 'eth_chainId' });
  if (Number(after) !== SEPOLIA.chainId) throw new WalletError('Ju lutem kaloni në rrjetin Sepolia në MetaMask.');
}

/** EIP-191 personal_sign — nuk kushton gas dhe nuk autorizon asnjë transaksion. */
export async function signMessage(address, message) {
  const eth = requireEthereum();
  return eth.request({ method: 'personal_sign', params: [hexlify(toUtf8Bytes(message)), address] });
}

/** Nënshkrim me portofol demo (çelës lokal) — i njëjti format EIP-191 si personal_sign. */
export function signWithDemoWallet(privateKey, message) {
  return new Wallet(privateKey).signMessage(message);
}

/**
 * Mbrojtje anti-phishing në anën e klientit: përpara nënshkrimit verifikojmë që mesazhi SIWE
 * është për KËTË domain, për KËTË adresë dhe për rrjetin e pritur.
 */
export function validateSiweChallenge(challenge, address, expectedChainId) {
  const lines = String(challenge?.message ?? '').split('\n');
  const host = window.location.host;
  const expectedHeader = `${host} wants you to sign in with your Ethereum account:`;
  if (lines[0] !== expectedHeader) {
    const claimed = lines[0]?.split(' ')[0] ?? '?';
    throw new WalletError(
      `Domain-i në mesazh (${claimed}) nuk përputhet me faqen aktuale (${host}). Kyçja u ndal për të parandaluar phishing.`,
    );
  }
  if (lines[1] !== address) throw new WalletError('Adresa në mesazhin SIWE nuk përputhet me portofolin tuaj.');
  if (!lines.includes(`Chain ID: ${expectedChainId}`)) throw new WalletError('Chain ID në mesazh nuk është Sepolia.');
  if (!lines.includes(`Nonce: ${challenge.nonce}`)) throw new WalletError('Nonce në mesazh nuk përputhet.');
}

/**
 * EIP-712 (eth_signTypedData_v4) — profesori nënshkruan notën. Portofoli e shfaq mesazhin e strukturuar
 * (student, lëndë, notë, kohë), jo një varg hex të pakuptueshëm.
 */
export async function signTypedData(address, { domain, types, primaryType, message }) {
  const eth = requireEthereum();
  const payload = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      ...types,
    },
    primaryType,
    domain,
    message,
  };
  return eth.request({ method: 'eth_signTypedData_v4', params: [address, JSON.stringify(payload)] });
}

/** Njëlloj si më sipër, por me portofol demo (çelës lokal). */
export function signTypedDataWithDemoWallet(privateKey, { domain, types, message }) {
  return new Wallet(privateKey).signTypedData(domain, types, message);
}

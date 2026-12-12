// Demo mode pa MetaMask + funksione ndihmese per notat.
// Perdorim: import { merrSigner, kontrata, krijoCommit } from "./wallet.js";
import { ethers } from "ethers";
import deployment from "./deployment.json";

export const ABI = [
  "function caktoProfesorin(uint256 lendaId, address profesor)",
  "function krijoAfat(uint256 afatId, string emri, uint8 semestri, uint64 fillimi, uint64 mbarimi)",
  "function mbyllAfatin(uint256 afatId)",
  "function vendosNoten(address student, uint256 lendaId, uint256 afatId, bytes32 commit)",
  "function korrigjoNoten(address student, uint256 lendaId, uint256 afatId, bytes32 commitIRi, string arsyeja)",
  "function hapAnkese(uint256 lendaId, uint256 afatId, string arsyeja)",
  "function pergjigjuAnkeses(address student, uint256 lendaId, uint256 afatId, bool pranohet, string pergjigja)",
  "function afatiHapur(uint256 afatId) view returns (bool)",
  "function afatet(uint256) view returns (string emri, uint8 semestri, uint64 fillimi, uint64 mbarimi, bool ekziston)",
  "function ankesat(bytes32) view returns (uint8)",
  "function celesi(address student, uint256 lendaId, uint256 afatId) pure returns (bytes32)",
  "function verifiko(address student, uint256 lendaId, uint256 afatId, uint8 nota, bytes32 salt) view returns (bool)",
  "event NotaUVendos(bytes32 indexed celesi, address indexed student, uint256 indexed lendaId, uint256 afatId, bytes32 commit)",
  "event NotaUKorrigjua(bytes32 indexed celesi, bytes32 commitIVjeter, bytes32 commitIRi, address nga, string arsyeja, uint16 versioni)",
];

// Indekset e llogarive te `npx hardhat node` (te njejta si ne deploy.js)
const ROLET = { admin: 0, profesor: 1, student: 2 };

/** Demo mode aktivizohet me ?demo ne URL, ose automatikisht kur s'ka MetaMask. */
export function eshteDemo() {
  return new URLSearchParams(location.search).has("demo") || !window.ethereum;
}

/**
 * Kthen signer-in:
 *  - demo: llogaria e Hardhat-it per rolin e zgjedhur (pa MetaMask, pa popup)
 *  - normal: MetaMask
 */
export async function merrSigner(roli = "student") {
  if (eshteDemo()) {
    const provider = new ethers.JsonRpcProvider(deployment.rpc);
    return provider.getSigner(ROLET[roli]);
  }
  const provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  return provider.getSigner();
}

export function kontrata(signerOseProvider) {
  return new ethers.Contract(deployment.adresa, ABI, signerOseProvider);
}

/** Vetem lexim (verifikimi) – s'ka nevoje per wallet fare. */
export function kontrataLexim() {
  return kontrata(new ethers.JsonRpcProvider(deployment.rpc));
}

/**
 * Krijon commitment-in per noten. SALT-i NUK shkon ne blockchain:
 * ruhet off-chain dhe i jepet studentit (ne PDF / QR).
 * Pa salt, dikush mund t'i provoje te gjitha notat 5–10 dhe ta gjeje noten.
 */
export function krijoCommit(student, lendaId, afatId, nota) {
  const salt = ethers.hexlify(ethers.randomBytes(32));
  const commit = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["address", "uint256", "uint256", "uint8", "bytes32"],
      [student, lendaId, afatId, nota, salt]
    )
  );
  return { commit, salt };
}

/** Linku qe vendoset ne QR per verifikim nga punedhenesi. */
export function linkuVerifikimit({ student, lendaId, afatId, nota, salt }) {
  const p = new URLSearchParams({ s: student, l: lendaId, a: afatId, n: nota, salt });
  return `${location.origin}/verifiko.html?${p}`;
}

/* Shembull ne UI (React ose vanilla):

   // Ndrrimi i rolit ne demo:
   <select onChange={e => setRoli(e.target.value)}>
     <option value="admin">Admin</option>
     <option value="profesor">Profesor</option>
     <option value="student">Student</option>
   </select>

   // Profesori vendos noten:
   const signer = await merrSigner("profesor");
   const { commit, salt } = krijoCommit(studenti, 1, 1, 9);
   await (await kontrata(signer).vendosNoten(studenti, 1, 1, commit)).wait();
   // ruaje salt-in ne DB/off-chain dhe gjenero QR:
   //   import QRCode from "qrcode";
   //   const img = await QRCode.toDataURL(linkuVerifikimit({ student: studenti, lendaId: 1, afatId: 1, nota: 9, salt }));
*/

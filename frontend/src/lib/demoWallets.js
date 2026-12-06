// Dy portofola demo për të provuar kyçjen pa MetaMask.
// Çelësat privatë janë PUBLIKË këtu në kod: përdori vetëm për demonstrim, kurrë me para reale.
// Nënshkrimi bëhet lokalisht në shfletues; serveri e verifikon njësoj si një nënshkrim nga MetaMask.
// Fshihen nga faqja me VITE_DEMO_WALLETS=false.
export const DEMO_WALLETS = [
  {
    role: 'STUDENT',
    label: 'Student',
    who: 'Arbër Krasniqi',
    address: '0xFD2754e8FaC508930182518B0C9Dd7dD9c2A7ae1',
    privateKey: '0x740f919bc161b8bb86d952879a865425055627732b90a2a1a0f50f82cac99d3b',
  },
  {
    role: 'PROFESSOR',
    label: 'Profesor',
    who: 'Teknologjitë Blockchain',
    address: '0x1688dEB6e754284e2304f15a7557d86Cd8F9394c',
    privateKey: '0x22a0dc0181dd7b6ec65407ac77f6ad4fbb45c6e1faeaccccc9b87c0e3552744f',
  },
];

export const demoWalletsEnabled = import.meta.env.VITE_DEMO_WALLETS !== 'false';

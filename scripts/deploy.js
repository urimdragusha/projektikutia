// npx hardhat node            (terminali 1)
// npx hardhat run scripts/deploy.js --network localhost   (terminali 2)
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

async function main() {
  const [admin, profesor, student] = await ethers.getSigners();

  const Kontrata = await ethers.getContractFactory("SistemiNotave");
  const c = await Kontrata.deploy(admin.address);
  await c.waitForDeployment();
  const adresa = await c.getAddress();

  // Lenda 1 = "Siguria Kibernetike" (emrat e lendeve mbahen off-chain)
  await (await c.caktoProfesorin(1, profesor.address)).wait();

  // Afati 1: hapet tani, zgjat 7 dite
  const tani = (await ethers.provider.getBlock("latest")).timestamp;
  await (await c.krijoAfat(1, "Afati i Janarit", 1, tani, tani + 7 * 24 * 3600)).wait();

  const info = {
    adresa,
    rpc: "http://127.0.0.1:8545",
    llogarite: { admin: admin.address, profesor: profesor.address, student: student.address },
  };
  const dalja = path.join(__dirname, "..", "frontend", "deployment.json");
  fs.mkdirSync(path.dirname(dalja), { recursive: true });
  fs.writeFileSync(dalja, JSON.stringify(info, null, 2));

  console.log("SistemiNotave:", adresa);
  console.log("Admin:", admin.address, "| Profesor:", profesor.address, "| Student:", student.address);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

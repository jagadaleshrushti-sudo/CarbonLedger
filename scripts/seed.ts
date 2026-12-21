// Deploys CarbonLedger to the local Hardhat node, adds demo data, and writes
// the address + ABI to frontend/src/deployment.json.
// Run "npm run node" in one terminal, then "npm run seed" in another.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { network } from "hardhat";

const { ethers } = await network.create({ network: "localhost" });

const signers = await ethers.getSigners();
if (signers.length < 6) {
  throw new Error("Start the local node with: npm run node");
}

// The standard Hardhat test accounts. They are public test keys. Never use them for real money.
const [admin, auditor, producer, buyer, producer2] = signers;

console.log("Admin (account 0):   ", admin.address);
console.log("Auditor (account 1): ", auditor.address);
console.log("Producer (account 2):", producer.address);
console.log("Buyer (account 3):   ", buyer.address);
console.log("Producer2 (account 4):", producer2.address);

// Helper: send a transaction and wait for the block.
async function send(txPromise: Promise<any>) {
  const tx = await txPromise;
  return await tx.wait();
}

// 1. Deploy the contract. Account 0 becomes the admin and the first auditor.
const registry = await ethers.deployContract("CarbonLedger", [], { signer: admin });
await registry.waitForDeployment();
const address = await registry.getAddress();
console.log("\nCarbonLedger deployed at:", address);

// 2. Add account 1 as an auditor.
await send(registry.connect(admin).setAuditor(auditor.address, true));

// 3. Project 1: solar plant. Verified and issued 80 credits.
await send(
  registry
    .connect(producer)
    .registerProject("Pune Rooftop Solar", "Solar", "Pune, Maharashtra", 120n)
);
await send(registry.connect(auditor).verifyProject(1n));
await send(registry.connect(auditor).issueCredits(1n, 80n));
await send(registry.connect(producer).listCredits(30n, ethers.parseEther("0.002")));

// 4. Project 2: tree plantation. Verified and issued 120 credits.
await send(
  registry
    .connect(producer2)
    .registerProject("Sahyadri Tree Plantation", "Tree Plantation", "Satara, Maharashtra", 200n)
);
await send(registry.connect(auditor).verifyProject(2n));
await send(registry.connect(auditor).issueCredits(2n, 120n));
await send(registry.connect(producer2).listCredits(50n, ethers.parseEther("0.0015")));

// 5. Project 3: biogas plant. Still pending, so no credits yet.
await send(
  registry.connect(producer2).registerProject("Nashik Biogas Plant", "Biogas", "Nashik, Maharashtra", 60n)
);

// 6. The buyer buys 10 credits from listing 1 and retires 4 of them.
await send(
  registry.connect(buyer).buyCredits(1n, 10n, { value: ethers.parseEther("0.002") * 10n })
);
await send(registry.connect(buyer).retireCredits(4n, "Offset for company travel, 2026"));

// 7. Write the contract address and ABI for the React app.
const artifactPath = "artifacts/contracts/CarbonLedger.sol/CarbonLedger.json";
const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));

mkdirSync("frontend/src", { recursive: true });
writeFileSync(
  "frontend/src/deployment.json",
  JSON.stringify({ chainId: 31337, address, abi: artifact.abi }, null, 2)
);

console.log("\nDemo data added.");
console.log("Wrote frontend/src/deployment.json");
console.log("Totals: issued =", (await registry.totalIssued()).toString(),
  "listed =", (await registry.totalListed()).toString(),
  "retired =", (await registry.totalRetired()).toString());

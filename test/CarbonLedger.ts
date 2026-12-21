import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

describe("CarbonLedger", function () {
  let registry: any;
  let admin: any;
  let auditor: any;
  let producer: any;
  let buyer: any;
  let other: any;

  const PRICE = ethers.parseEther("0.01");

  beforeEach(async function () {
    [admin, auditor, producer, buyer, other] = await ethers.getSigners();

    registry = await ethers.deployContract("CarbonLedger");
    await registry.waitForDeployment();

    // The admin adds a second auditor.
    await (await registry.setAuditor(auditor.address, true)).wait();
  });

  // Registers a project from the producer account and returns its ID.
  async function addProject(capacity = 100n) {
    await (
      await registry
        .connect(producer)
        .registerProject("Pune Solar Farm", "Solar", "Pune", capacity)
    ).wait();
    return await registry.projectCount();
  }

  // Registers a project and verifies it by the auditor.
  async function addVerifiedProject(capacity = 100n) {
    const id = await addProject(capacity);
    await (await registry.connect(auditor).verifyProject(id)).wait();
    return id;
  }

  // Issues credits to the producer of a project.
  async function issue(projectId: any, amount: any) {
    await (await registry.connect(auditor).issueCredits(projectId, amount)).wait();
  }

  describe("Auditors", function () {
    it("sets the deployer as admin and auditor", async function () {
      expect(await registry.admin()).to.equal(admin.address);
      expect(await registry.auditors(admin.address)).to.equal(true);
      expect(await registry.auditors(auditor.address)).to.equal(true);
    });

    it("lets only the admin add or remove auditors", async function () {
      await expect(
        registry.connect(other).setAuditor(other.address, true)
      ).to.be.revertedWith("Only admin can do this");

      await expect(registry.setAuditor(other.address, true))
        .to.emit(registry, "AuditorUpdated")
        .withArgs(other.address, true);
      expect(await registry.auditors(other.address)).to.equal(true);

      await expect(registry.setAuditor(other.address, true)).to.be.revertedWith(
        "Auditor status is already set"
      );

      await expect(registry.setAuditor(other.address, false))
        .to.emit(registry, "AuditorUpdated")
        .withArgs(other.address, false);
      expect(await registry.auditors(other.address)).to.equal(false);
    });
  });

  describe("Projects", function () {
    it("registers a new project as pending", async function () {
      await expect(
        registry
          .connect(producer)
          .registerProject("Pune Solar Farm", "Solar", "Pune", 100n)
      )
        .to.emit(registry, "ProjectRegistered")
        .withArgs(1n, producer.address, "Pune Solar Farm");

      const project = await registry.getProject(1n);
      expect(project.name).to.equal("Pune Solar Farm");
      expect(project.projectType).to.equal("Solar");
      expect(project.location).to.equal("Pune");
      expect(project.capacityTonnes).to.equal(100n);
      expect(project.producer).to.equal(producer.address);
      expect(project.creditsIssued).to.equal(0n);
      expect(Number(project.status)).to.equal(0);
    });

    it("does not accept a project with missing details", async function () {
      await expect(
        registry.connect(producer).registerProject("", "Solar", "Pune", 100n)
      ).to.be.revertedWith("Name is required");
      await expect(
        registry.connect(producer).registerProject("Plant", "Solar", "Pune", 0n)
      ).to.be.revertedWith("Capacity must be more than 0");
    });

    it("lets an auditor verify or reject a pending project", async function () {
      const first = await addProject();
      const second = await addProject();

      await expect(
        registry.connect(producer).verifyProject(first)
      ).to.be.revertedWith("Only auditor can do this");

      await expect(registry.connect(auditor).verifyProject(first))
        .to.emit(registry, "ProjectVerified")
        .withArgs(first, auditor.address);
      expect(Number((await registry.getProject(first)).status)).to.equal(1);

      await expect(
        registry.connect(auditor).verifyProject(first)
      ).to.be.revertedWith("Project is not pending");

      await expect(registry.connect(auditor).rejectProject(second))
        .to.emit(registry, "ProjectRejected")
        .withArgs(second, auditor.address);
      expect(Number((await registry.getProject(second)).status)).to.equal(2);
    });
  });

  describe("Issuing credits", function () {
    it("issues credits only to verified projects and within capacity", async function () {
      const id = await addProject(100n);

      await expect(
        registry.connect(auditor).issueCredits(id, 10n)
      ).to.be.revertedWith("Project is not verified");

      await (await registry.connect(auditor).verifyProject(id)).wait();

      await expect(
        registry.connect(producer).issueCredits(id, 10n)
      ).to.be.revertedWith("Only auditor can do this");

      await expect(
        registry.connect(auditor).issueCredits(id, 0n)
      ).to.be.revertedWith("Amount must be more than 0");

      await expect(registry.connect(auditor).issueCredits(id, 60n))
        .to.emit(registry, "CreditsIssued")
        .withArgs(id, producer.address, 60n);

      expect(await registry.balanceOf(producer.address)).to.equal(60n);
      expect(await registry.totalIssued()).to.equal(60n);

      // 60 + 50 is more than the capacity of 100.
      await expect(
        registry.connect(auditor).issueCredits(id, 50n)
      ).to.be.revertedWith("Exceeds project capacity");

      await issue(id, 40n);
      expect(await registry.balanceOf(producer.address)).to.equal(100n);
      expect((await registry.getProject(id)).creditsIssued).to.equal(100n);
    });
  });

  describe("Marketplace", function () {
    it("holds listed credits in the contract", async function () {
      const id = await addVerifiedProject(100n);
      await issue(id, 50n);

      await expect(registry.connect(producer).listCredits(20n, PRICE))
        .to.emit(registry, "CreditsListed")
        .withArgs(1n, producer.address, 20n, PRICE);

      expect(await registry.balanceOf(producer.address)).to.equal(30n);
      expect(await registry.totalListed()).to.equal(20n);

      const listing = await registry.getListing(1n);
      expect(listing.seller).to.equal(producer.address);
      expect(listing.remaining).to.equal(20n);
      expect(listing.pricePerCredit).to.equal(PRICE);
      expect(listing.active).to.equal(true);

      await expect(
        registry.connect(producer).listCredits(31n, PRICE)
      ).to.be.revertedWith("Not enough credits");
    });

    it("sells credits and pays the seller at once", async function () {
      const id = await addVerifiedProject(100n);
      await issue(id, 50n);
      await (await registry.connect(producer).listCredits(20n, PRICE)).wait();

      const balanceBefore = await ethers.provider.getBalance(producer.address);

      await expect(
        registry.connect(buyer).buyCredits(1n, 5n, { value: PRICE * 5n })
      )
        .to.emit(registry, "CreditsBought")
        .withArgs(1n, buyer.address, producer.address, 5n, PRICE * 5n);

      const balanceAfter = await ethers.provider.getBalance(producer.address);
      expect(balanceAfter - balanceBefore).to.equal(PRICE * 5n);

      expect(await registry.balanceOf(buyer.address)).to.equal(5n);
      expect(await registry.totalListed()).to.equal(15n);
      expect((await registry.getListing(1n)).remaining).to.equal(15n);
    });

    it("rejects wrong payment and buys above the remaining amount", async function () {
      const id = await addVerifiedProject(100n);
      await issue(id, 50n);
      await (await registry.connect(producer).listCredits(20n, PRICE)).wait();

      await expect(
        registry.connect(buyer).buyCredits(1n, 5n, { value: PRICE * 4n })
      ).to.be.revertedWith("Wrong payment");

      await expect(
        registry.connect(buyer).buyCredits(1n, 21n, { value: PRICE * 21n })
      ).to.be.revertedWith("Invalid amount");

      await expect(
        registry.connect(buyer).buyCredits(99n, 1n, { value: PRICE })
      ).to.be.revertedWith("Listing not found");

      // Buy the rest of the listing. It closes after that.
      await (await registry.connect(buyer).buyCredits(1n, 20n, { value: PRICE * 20n })).wait();
      expect((await registry.getListing(1n)).active).to.equal(false);
      expect(await registry.totalListed()).to.equal(0n);

      await expect(
        registry.connect(buyer).buyCredits(1n, 1n, { value: PRICE })
      ).to.be.revertedWith("Listing is not active");
    });

    it("returns unsold credits when the seller cancels", async function () {
      const id = await addVerifiedProject(100n);
      await issue(id, 50n);
      await (await registry.connect(producer).listCredits(20n, PRICE)).wait();
      await (
        await registry.connect(buyer).buyCredits(1n, 5n, { value: PRICE * 5n })
      ).wait();

      await expect(
        registry.connect(buyer).cancelListing(1n)
      ).to.be.revertedWith("Only seller can cancel");

      await expect(registry.connect(producer).cancelListing(1n))
        .to.emit(registry, "ListingCancelled")
        .withArgs(1n, producer.address, 15n);

      // 50 - 20 listed + 15 returned = 45.
      expect(await registry.balanceOf(producer.address)).to.equal(45n);
      expect(await registry.totalListed()).to.equal(0n);
      expect((await registry.getListing(1n)).active).to.equal(false);
    });
  });

  describe("Retirement", function () {
    it("retires credits forever and keeps a record", async function () {
      const id = await addVerifiedProject(100n);
      await issue(id, 50n);

      await expect(
        registry.connect(producer).retireCredits(10n, "Company travel 2026")
      )
        .to.emit(registry, "CreditsRetired")
        .withArgs(1n, producer.address, 10n, "Company travel 2026");

      expect(await registry.balanceOf(producer.address)).to.equal(40n);
      expect(await registry.totalRetired()).to.equal(10n);

      const record = await registry.getRetirement(1n);
      expect(record.account).to.equal(producer.address);
      expect(record.amount).to.equal(10n);
      expect(record.reason).to.equal("Company travel 2026");
      expect(record.timestamp).to.be.greaterThan(0n);

      await expect(
        registry.connect(producer).retireCredits(41n, "Too many")
      ).to.be.revertedWith("Not enough credits");
    });

    it("keeps the credit accounting exact", async function () {
      const id = await addVerifiedProject(100n);
      await issue(id, 50n); // producer: 50
      await (await registry.connect(producer).listCredits(20n, PRICE)).wait(); // producer: 30, listed: 20
      await (
        await registry.connect(buyer).buyCredits(1n, 5n, { value: PRICE * 5n })
      ).wait(); // buyer: 5, listed: 15
      await (await registry.connect(buyer).retireCredits(3n, "Offset")).wait(); // buyer: 2, retired: 3

      const producerBalance = await registry.balanceOf(producer.address);
      const buyerBalance = await registry.balanceOf(buyer.address);
      const listed = await registry.totalListed();
      const retired = await registry.totalRetired();
      const issued = await registry.totalIssued();

      expect(producerBalance).to.equal(30n);
      expect(buyerBalance).to.equal(2n);
      expect(listed).to.equal(15n);
      expect(retired).to.equal(3n);

      // Every issued credit is held, listed or retired. No credit is counted twice.
      expect(issued).to.equal(producerBalance + buyerBalance + listed + retired);
    });
  });
});

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title CarbonLedger - Blockchain Carbon Credit Registry
/// @notice A registry where green projects earn carbon credits.
/// @dev 1 credit = 1 tonne of CO2. Auditors verify projects and issue credits.
///      Producers sell credits on a small marketplace. Buyers retire credits
///      forever to claim a real emission cut.
contract CarbonLedger {
    // Life of a project.
    enum ProjectStatus {
        Pending, // Registered, not checked yet.
        Verified, // A registrar/auditor checked it. Credits can be issued.
        Rejected // The auditor refused it.
    }

    // A green project, for example a solar plant or a tree plantation.
    struct Project {
        uint256 id; // Unique project ID. Starts at 1.
        string name; // Name of the project.
        string projectType; // Solar, Tree Plantation, Biogas, ...
        string location; // Place of the project.
        uint256 capacityTonnes; // Maximum credits this project can earn.
        address producer; // Owner of the project.
        ProjectStatus status; // Current status.
        uint256 creditsIssued; // Credits issued so far.
        bool exists; // True if the project is in the registry.
    }

    // A sell order for credits.
    struct Listing {
        uint256 id; // Unique listing ID. Starts at 1.
        address seller; // Who listed the credits.
        uint256 amount; // Size of the order when it was created.
        uint256 remaining; // Credits left to buy.
        uint256 pricePerCredit; // Price of one credit in wei.
        bool active; // True while credits are left to buy.
    }

    // Proof that credits were retired forever.
    struct Retirement {
        uint256 id; // Unique retirement ID. Starts at 1.
        address account; // Who retired the credits.
        uint256 amount; // How many credits were retired.
        string reason; // Why the credits were retired.
        uint256 timestamp; // Block time of the retirement.
    }

    // The account that deployed the contract. It manages the auditor list.
    address public immutable admin;

    // Approved auditors. A true value means the address can verify projects.
    mapping(address => bool) public auditors;

    // Available credits of each account. Listed credits are held by the contract.
    mapping(address => uint256) private balances;

    // Records by ID.
    mapping(uint256 => Project) private projects;
    mapping(uint256 => Listing) private listings;
    mapping(uint256 => Retirement) private retirements;

    // Counters. ID 0 means "not found".
    uint256 public projectCount;
    uint256 public listingCount;
    uint256 public retirementCount;

    // Totals used to check that no credit is counted twice.
    uint256 public totalIssued; // All credits ever issued.
    uint256 public totalRetired; // All credits retired forever.
    uint256 public totalListed; // Credits held by the contract for active listings.

    // Events. The front-end reads these to build the activity log.
    event AuditorUpdated(address indexed auditor, bool enabled);
    event ProjectRegistered(uint256 indexed projectId, address indexed producer, string name);
    event ProjectVerified(uint256 indexed projectId, address indexed auditor);
    event ProjectRejected(uint256 indexed projectId, address indexed auditor);
    event CreditsIssued(uint256 indexed projectId, address indexed producer, uint256 amount);
    event CreditsListed(
        uint256 indexed listingId,
        address indexed seller,
        uint256 amount,
        uint256 pricePerCredit
    );
    event CreditsBought(
        uint256 indexed listingId,
        address indexed buyer,
        address indexed seller,
        uint256 amount,
        uint256 totalPrice
    );
    event ListingCancelled(uint256 indexed listingId, address indexed seller, uint256 returned);
    event CreditsRetired(
        uint256 indexed retirementId,
        address indexed account,
        uint256 amount,
        string reason
    );

    // Only the admin can call these functions.
    modifier onlyAdmin() {
        require(msg.sender == admin, "Only admin can do this");
        _;
    }

    // Only an approved auditor can call these functions.
    modifier onlyAuditor() {
        require(auditors[msg.sender], "Only auditor can do this");
        _;
    }

    constructor() {
        admin = msg.sender;
        // The admin is an auditor at the start.
        auditors[msg.sender] = true;
        emit AuditorUpdated(msg.sender, true);
    }

    // ---------------------------------------------------------------
    // Auditors
    // ---------------------------------------------------------------

    /// @notice Add or remove an auditor. Only the admin can call this.
    function setAuditor(address auditor, bool enabled) external onlyAdmin {
        require(auditor != address(0), "Invalid address");
        require(auditors[auditor] != enabled, "Auditor status is already set");
        auditors[auditor] = enabled;
        emit AuditorUpdated(auditor, enabled);
    }

    // ---------------------------------------------------------------
    // Projects
    // ---------------------------------------------------------------

    /// @notice Register a new green project. It starts in the Pending state.
    /// @param capacityTonnes Maximum credits the project can earn.
    function registerProject(
        string calldata name,
        string calldata projectType,
        string calldata location,
        uint256 capacityTonnes
    ) external returns (uint256 projectId) {
        require(bytes(name).length > 0, "Name is required");
        require(bytes(projectType).length > 0, "Project type is required");
        require(bytes(location).length > 0, "Location is required");
        require(capacityTonnes > 0, "Capacity must be more than 0");

        projectCount += 1;
        projectId = projectCount;

        projects[projectId] = Project({
            id: projectId,
            name: name,
            projectType: projectType,
            location: location,
            capacityTonnes: capacityTonnes,
            producer: msg.sender,
            status: ProjectStatus.Pending,
            creditsIssued: 0,
            exists: true
        });

        emit ProjectRegistered(projectId, msg.sender, name);
    }

    /// @notice An auditor checks a pending project and marks it as verified.
    function verifyProject(uint256 projectId) external onlyAuditor {
        Project storage project = projects[projectId];
        require(project.exists, "Project not found");
        require(project.status == ProjectStatus.Pending, "Project is not pending");

        project.status = ProjectStatus.Verified;
        emit ProjectVerified(projectId, msg.sender);
    }

    /// @notice An auditor refuses a pending project. No credits can be issued to it.
    function rejectProject(uint256 projectId) external onlyAuditor {
        Project storage project = projects[projectId];
        require(project.exists, "Project not found");
        require(project.status == ProjectStatus.Pending, "Project is not pending");

        project.status = ProjectStatus.Rejected;
        emit ProjectRejected(projectId, msg.sender);
    }

    /// @notice An auditor issues new credits to the producer of a verified project.
    /// @dev Total issued credits of a project can not pass its capacity.
    function issueCredits(uint256 projectId, uint256 amount) external onlyAuditor {
        Project storage project = projects[projectId];
        require(project.exists, "Project not found");
        require(project.status == ProjectStatus.Verified, "Project is not verified");
        require(amount > 0, "Amount must be more than 0");
        require(
            project.creditsIssued + amount <= project.capacityTonnes,
            "Exceeds project capacity"
        );

        project.creditsIssued += amount;
        balances[project.producer] += amount;
        totalIssued += amount;

        emit CreditsIssued(projectId, project.producer, amount);
    }

    // ---------------------------------------------------------------
    // Marketplace
    // ---------------------------------------------------------------

    /// @notice Put credits up for sale. The contract holds them until they are bought.
    function listCredits(
        uint256 amount,
        uint256 pricePerCredit
    ) external returns (uint256 listingId) {
        require(amount > 0, "Amount must be more than 0");
        require(pricePerCredit > 0, "Price must be more than 0");
        require(balances[msg.sender] >= amount, "Not enough credits");

        // Move the credits from the seller to the contract.
        balances[msg.sender] -= amount;
        totalListed += amount;

        listingCount += 1;
        listingId = listingCount;

        listings[listingId] = Listing({
            id: listingId,
            seller: msg.sender,
            amount: amount,
            remaining: amount,
            pricePerCredit: pricePerCredit,
            active: true
        });

        emit CreditsListed(listingId, msg.sender, amount, pricePerCredit);
    }

    /// @notice Buy part or all of a listing. The seller receives the payment at once.
    /// @dev Send the total cost as msg.value: amount * pricePerCredit.
    function buyCredits(uint256 listingId, uint256 amount) external payable {
        Listing storage listing = listings[listingId];
        require(listing.id != 0, "Listing not found");
        require(listing.active, "Listing is not active");
        require(amount > 0 && amount <= listing.remaining, "Invalid amount");

        uint256 cost = amount * listing.pricePerCredit;
        require(msg.value == cost, "Wrong payment");

        // Update the state before sending the money.
        listing.remaining -= amount;
        if (listing.remaining == 0) {
            listing.active = false;
        }
        totalListed -= amount;
        balances[msg.sender] += amount;

        emit CreditsBought(listingId, msg.sender, listing.seller, amount, cost);

        (bool ok, ) = payable(listing.seller).call{value: cost}("");
        require(ok, "Payment failed");
    }

    /// @notice The seller stops a listing. Unsold credits go back to the seller.
    function cancelListing(uint256 listingId) external {
        Listing storage listing = listings[listingId];
        require(listing.id != 0, "Listing not found");
        require(listing.seller == msg.sender, "Only seller can cancel");
        require(listing.active, "Listing is not active");

        uint256 returned = listing.remaining;
        listing.remaining = 0;
        listing.active = false;
        totalListed -= returned;
        balances[msg.sender] += returned;

        emit ListingCancelled(listingId, msg.sender, returned);
    }

    // ---------------------------------------------------------------
    // Retirement
    // ---------------------------------------------------------------

    /// @notice Retire credits forever. Retired credits can never be sold or moved again.
    /// @dev This is how a company claims a real cut in its emissions.
    function retireCredits(uint256 amount, string calldata reason) external {
        require(amount > 0, "Amount must be more than 0");
        require(balances[msg.sender] >= amount, "Not enough credits");

        balances[msg.sender] -= amount;
        totalRetired += amount;

        retirementCount += 1;
        uint256 retirementId = retirementCount;
        retirements[retirementId] = Retirement({
            id: retirementId,
            account: msg.sender,
            amount: amount,
            reason: reason,
            timestamp: block.timestamp
        });

        emit CreditsRetired(retirementId, msg.sender, amount, reason);
    }

    // ---------------------------------------------------------------
    // Read functions for the front-end
    // ---------------------------------------------------------------

    /// @notice Available credits of an account. Listed credits are not included.
    function balanceOf(address account) external view returns (uint256) {
        return balances[account];
    }

    /// @notice Read one project.
    function getProject(uint256 projectId) external view returns (Project memory) {
        require(projects[projectId].exists, "Project not found");
        return projects[projectId];
    }

    /// @notice Read one listing.
    function getListing(uint256 listingId) external view returns (Listing memory) {
        require(listings[listingId].id != 0, "Listing not found");
        return listings[listingId];
    }

    /// @notice Read one retirement record.
    function getRetirement(uint256 retirementId) external view returns (Retirement memory) {
        require(retirements[retirementId].id != 0, "Retirement not found");
        return retirements[retirementId];
    }

    /// @notice Read all projects in one call.
    function getAllProjects() external view returns (Project[] memory) {
        Project[] memory all = new Project[](projectCount);
        for (uint256 i = 1; i <= projectCount; i++) {
            all[i - 1] = projects[i];
        }
        return all;
    }

    /// @notice Read all listings in one call. Includes closed listings.
    function getAllListings() external view returns (Listing[] memory) {
        Listing[] memory all = new Listing[](listingCount);
        for (uint256 i = 1; i <= listingCount; i++) {
            all[i - 1] = listings[i];
        }
        return all;
    }

    /// @notice Read all retirement records in one call.
    function getRetirements() external view returns (Retirement[] memory) {
        Retirement[] memory all = new Retirement[](retirementCount);
        for (uint256 i = 1; i <= retirementCount; i++) {
            all[i - 1] = retirements[i];
        }
        return all;
    }
}

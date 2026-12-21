import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import {
  CONTRACT_ADDRESS,
  CONTRACT_ABI,
  DEMO_ACCOUNTS,
  EXPECTED_CHAIN_ID,
  RPC_URL,
  demoWallet,
  fmtEth,
  short,
} from "./chain.js";

const EMPTY_PROJECT = { name: "", projectType: "Solar", location: "", capacity: "" };
const PROJECT_TYPES = [
  "Solar",
  "Tree Plantation",
  "Biogas",
  "Waste Management",
  "Wind",
  "Electric Vehicle",
];

// Turn a wallet or contract error into one short line for the user.
function messageOf(err) {
  return (
    err?.shortMessage ||
    err?.reason ||
    err?.info?.error?.message ||
    err?.error?.message ||
    err?.message ||
    "Something went wrong."
  );
}

function statusName(status) {
  const value = Number(status);
  if (value === 1) return "Verified";
  if (value === 2) return "Rejected";
  return "Pending";
}

// Readable text for each contract event.
function eventInfo(name, args) {
  switch (name) {
    case "ProjectRegistered":
      return {
        title: `New project #${args[0]}: ${args[2]}`,
        detail: `Registered by ${short(args[1])}`,
      };
    case "ProjectVerified":
      return {
        title: `Project #${args[0]} verified`,
        detail: `Approved by auditor ${short(args[1])}`,
      };
    case "ProjectRejected":
      return {
        title: `Project #${args[0]} rejected`,
        detail: `Refused by auditor ${short(args[1])}`,
      };
    case "CreditsIssued":
      return {
        title: `+${args[2]} credits issued`,
        detail: `Project #${args[0]} → ${short(args[1])}`,
      };
    case "CreditsListed":
      return {
        title: `Listing #${args[0]}: ${args[2]} credits at ${fmtEth(args[3])} ETH each`,
        detail: `Seller ${short(args[1])}`,
      };
    case "CreditsBought":
      return {
        title: `${args[3]} credits bought for ${fmtEth(args[4])} ETH`,
        detail: `${short(args[1])} bought from ${short(args[2])}`,
      };
    case "ListingCancelled":
      return {
        title: `Listing #${args[0]} cancelled`,
        detail: `${args[2]} credits returned to ${short(args[1])}`,
      };
    case "CreditsRetired":
      return {
        title: `${args[2]} credits retired forever`,
        detail: `${short(args[1])} — "${args[3]}"`,
      };
    case "AuditorUpdated":
      return {
        title: args[1] ? "Auditor added" : "Auditor removed",
        detail: short(args[0]),
      };
    default:
      return { title: name, detail: "" };
  }
}

// Ask MetaMask for the account and check that it is on the local chain.
async function connectMetaMask() {
  if (!window.ethereum) {
    throw new Error("MetaMask is not installed in this browser.");
  }
  const browserProvider = new ethers.BrowserProvider(window.ethereum);
  await browserProvider.send("eth_requestAccounts", []);
  const net = await browserProvider.getNetwork();
  if (Number(net.chainId) !== EXPECTED_CHAIN_ID) {
    throw new Error(
      `Switch MetaMask to the local Hardhat chain (chain ID ${EXPECTED_CHAIN_ID}).`
    );
  }
  return browserProvider.getSigner();
}

function formatTime(seconds) {
  const value = Number(seconds);
  if (!value) return "";
  return new Date(value * 1000).toLocaleString();
}

export default function App() {
  const [provider] = useState(
    () =>
      new ethers.JsonRpcProvider(RPC_URL, EXPECTED_CHAIN_ID, {
        staticNetwork: true,
      })
  );

  // "0" to "5" selects a local demo account. "metamask" uses the browser wallet.
  const [accountKey, setAccountKey] = useState("0");
  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState("");

  // loading | ready | missing (no contract at the address) | error (no node)
  const [chainState, setChainState] = useState("loading");
  const [chainError, setChainError] = useState("");

  const [projects, setProjects] = useState([]);
  const [listings, setListings] = useState([]);
  const [retirements, setRetirements] = useState([]);
  const [events, setEvents] = useState([]);
  const [totals, setTotals] = useState({ issued: 0n, listed: 0n, retired: 0n });

  const [balance, setBalance] = useState(0n);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAuditor, setIsAuditor] = useState(false);

  const [tab, setTab] = useState("projects");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  // Small form states.
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT);
  const [issueAmounts, setIssueAmounts] = useState({});
  const [listForm, setListForm] = useState({ amount: "", price: "" });
  const [buyAmounts, setBuyAmounts] = useState({});
  const [retireForm, setRetireForm] = useState({ amount: "", reason: "" });

  const [version, setVersion] = useState(0);

  const withSigner = useCallback(
    (s) => new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, s),
    []
  );

  // Read all chain data: projects, listings, retirements, totals and events.
  const loadChain = useCallback(async () => {
    try {
      const code = await provider.getCode(CONTRACT_ADDRESS);
      if (!code || code === "0x") {
        setChainState("missing");
        return;
      }

      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);
      const [allProjects, allListings, allRetirements, issued, listed, retired] =
        await Promise.all([
          contract.getAllProjects(),
          contract.getAllListings(),
          contract.getRetirements(),
          contract.totalIssued(),
          contract.totalListed(),
          contract.totalRetired(),
        ]);

      setProjects(
        allProjects.map((p) => ({
          id: p.id,
          name: p.name,
          projectType: p.projectType,
          location: p.location,
          capacityTonnes: p.capacityTonnes,
          producer: p.producer,
          status: p.status,
          creditsIssued: p.creditsIssued,
        }))
      );

      setListings(
        allListings.map((l) => ({
          id: l.id,
          seller: l.seller,
          amount: l.amount,
          remaining: l.remaining,
          pricePerCredit: l.pricePerCredit,
          active: l.active,
        }))
      );

      setRetirements(
        allRetirements.map((r) => ({
          id: r.id,
          account: r.account,
          amount: r.amount,
          reason: r.reason,
          timestamp: r.timestamp,
        }))
      );

      setTotals({ issued, listed, retired });

      // Build the activity log from the contract events.
      const logs = await provider.getLogs({
        address: CONTRACT_ADDRESS,
        fromBlock: 0,
        toBlock: "latest",
      });

      const blockNumbers = [...new Set(logs.map((log) => log.blockNumber))];
      const blocks = await Promise.all(
        blockNumbers.map((number) => provider.getBlock(number))
      );
      const timeByBlock = new Map(
        blockNumbers.map((number, i) => [
          number,
          blocks[i] ? Number(blocks[i].timestamp) : 0,
        ])
      );

      const parsedEvents = [];
      for (const log of logs) {
        try {
          const parsed = contract.interface.parseLog({
            topics: log.topics,
            data: log.data,
          });
          if (!parsed) continue;
          const info = eventInfo(parsed.name, parsed.args);
          parsedEvents.push({
            key: `${log.transactionHash}-${log.index}`,
            ...info,
            blockNumber: log.blockNumber,
            time: timeByBlock.get(log.blockNumber) || 0,
          });
        } catch {
          // A log from another contract. Ignore it.
        }
      }
      parsedEvents.reverse();
      setEvents(parsedEvents);

      setChainState("ready");
      setChainError("");
      setVersion((v) => v + 1);
    } catch (err) {
      setChainState("error");
      setChainError(messageOf(err));
    }
  }, [provider]);

  // Load now, then refresh every 5 seconds.
  useEffect(() => {
    loadChain();
    const timer = setInterval(loadChain, 5000);
    return () => clearInterval(timer);
  }, [loadChain]);

  // Create a signer when the selected account changes.
  useEffect(() => {
    let cancelled = false;
    async function setup() {
      try {
        const nextSigner =
          accountKey === "metamask"
            ? await connectMetaMask()
            : demoWallet(provider, Number(accountKey));
        if (cancelled) return;
        setSigner(nextSigner);
        setAccount(await nextSigner.getAddress());
      } catch (err) {
        if (cancelled) return;
        setNotice({ type: "err", text: messageOf(err) });
        if (accountKey !== "0") setAccountKey("0");
      }
    }
    setup();
    return () => {
      cancelled = true;
    };
  }, [accountKey, provider]);

  // Read the balance and role of the chosen account.
  useEffect(() => {
    if (!account || chainState !== "ready") return;
    let cancelled = false;
    async function readAccount() {
      try {
        const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);
        const [bal, adminAddress, auditorFlag] = await Promise.all([
          contract.balanceOf(account),
          contract.admin(),
          contract.auditors(account),
        ]);
        if (cancelled) return;
        setBalance(bal);
        setIsAdmin(adminAddress.toLowerCase() === account.toLowerCase());
        setIsAuditor(Boolean(auditorFlag));
      } catch {
        // The next poll will try again.
      }
    }
    readAccount();
    return () => {
      cancelled = true;
    };
  }, [account, chainState, provider, version]);

  // Send one transaction, wait for it, then reload the chain data.
  async function runAction(successText, action) {
    if (!signer) {
      setNotice({ type: "err", text: "Select an account first." });
      return false;
    }
    setBusy(true);
    setNotice(null);
    try {
      const tx = await action(signer);
      if (tx && typeof tx.wait === "function") await tx.wait();
      setNotice({ type: "ok", text: successText });
      await loadChain();
      return true;
    } catch (err) {
      setNotice({ type: "err", text: messageOf(err) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------

  async function handleRegister(e) {
    e.preventDefault();
    const capacity = Number(projectForm.capacity);
    if (!projectForm.name.trim() || !projectForm.location.trim()) {
      setNotice({ type: "err", text: "Enter a project name and location." });
      return;
    }
    if (!Number.isFinite(capacity) || capacity <= 0) {
      setNotice({ type: "err", text: "Capacity must be a whole number above 0." });
      return;
    }
    const ok = await runAction(
      `Project "${projectForm.name.trim()}" registered. An auditor must verify it now.`,
      (s) =>
        withSigner(s).registerProject(
          projectForm.name.trim(),
          projectForm.projectType,
          projectForm.location.trim(),
          BigInt(Math.floor(capacity))
        )
    );
    if (ok) setProjectForm(EMPTY_PROJECT);
  }

  async function handleIssue(project) {
    const raw = issueAmounts[String(project.id)] ?? "";
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) {
      setNotice({ type: "err", text: "Enter how many credits to issue." });
      return;
    }
    const issue = BigInt(Math.floor(amount));
    const left = project.capacityTonnes - project.creditsIssued;
    if (issue > left) {
      setNotice({
        type: "err",
        text: `This project can receive only ${left.toString()} more credits.`,
      });
      return;
    }
    const ok = await runAction(`${issue.toString()} credits issued to the project owner.`, (s) =>
      withSigner(s).issueCredits(project.id, issue)
    );
    if (ok) setIssueAmounts((m) => ({ ...m, [String(project.id)]: "" }));
  }

  async function handleList(e) {
    e.preventDefault();
    const amount = Number(listForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setNotice({ type: "err", text: "Enter how many credits to sell." });
      return;
    }
    const credits = BigInt(Math.floor(amount));
    if (credits > balance) {
      setNotice({ type: "err", text: "You do not have that many available credits." });
      return;
    }
    let pricePerCredit;
    try {
      pricePerCredit = ethers.parseEther(String(listForm.price || "0"));
    } catch {
      setNotice({ type: "err", text: "Enter a valid price in ETH." });
      return;
    }
    if (pricePerCredit <= 0n) {
      setNotice({ type: "err", text: "Price must be more than 0." });
      return;
    }
    const ok = await runAction(
      `Listing created: ${credits.toString()} credits at ${fmtEth(pricePerCredit)} ETH each.`,
      (s) => withSigner(s).listCredits(credits, pricePerCredit)
    );
    if (ok) setListForm({ amount: "", price: "" });
  }

  async function handleBuy(listing) {
    const raw = buyAmounts[String(listing.id)] ?? "";
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) {
      setNotice({ type: "err", text: "Enter how many credits to buy." });
      return;
    }
    const credits = BigInt(Math.floor(amount));
    if (credits > listing.remaining) {
      setNotice({
        type: "err",
        text: `Only ${listing.remaining.toString()} credits are left in this listing.`,
      });
      return;
    }
    const cost = credits * listing.pricePerCredit;
    const ok = await runAction(
      `Bought ${credits.toString()} credits for ${fmtEth(cost)} ETH.`,
      (s) => withSigner(s).buyCredits(listing.id, credits, { value: cost })
    );
    if (ok) setBuyAmounts((m) => ({ ...m, [String(listing.id)]: "" }));
  }

  async function handleRetire(e) {
    e.preventDefault();
    const amount = Number(retireForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setNotice({ type: "err", text: "Enter how many credits to retire." });
      return;
    }
    const credits = BigInt(Math.floor(amount));
    if (credits > balance) {
      setNotice({ type: "err", text: "You do not have that many available credits." });
      return;
    }
    if (!retireForm.reason.trim()) {
      setNotice({ type: "err", text: "Write a short reason for the retirement." });
      return;
    }
    const ok = await runAction(
      `${credits.toString()} credits retired forever. They can not be used again.`,
      (s) => withSigner(s).retireCredits(credits, retireForm.reason.trim())
    );
    if (ok) setRetireForm({ amount: "", reason: "" });
  }

  // ---------------------------------------------------------------
  // Display helpers
  // ---------------------------------------------------------------

  const activeListings = listings.filter((l) => l.active).length;
  const sortedListings = [...listings].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.id < b.id ? 1 : -1;
  });
  const newestRetirements = [...retirements].reverse();
  const available = totals.issued - totals.retired - totals.listed;
  const selectedDemo =
    accountKey === "metamask"
      ? null
      : DEMO_ACCOUNTS.find((a) => String(a.index) === accountKey);

  // ---------------------------------------------------------------
  // Setup screen when the local chain or the contract is missing
  // ---------------------------------------------------------------

  const setupScreen = (
    <div className="panel setup">
      <h2>Local chain not found</h2>
      {chainState === "missing" ? (
        <p>
          There is no contract at{" "}
          <span className="mono">{short(CONTRACT_ADDRESS)}</span> on the local
          chain yet. The chain is running, but the contract is not deployed.
        </p>
      ) : (
        <p>
          The app can not reach the local Hardhat node at <span className="mono">/rpc</span>.
          {chainError ? ` (${chainError})` : ""}
        </p>
      )}
      <p>Open two terminals in the project folder and run these commands:</p>
      <pre>npm run node</pre>
      <pre>npm run seed</pre>
      <p>
        Wait until the seed script prints "Demo data added". This page checks
        again every few seconds.
      </p>
    </div>
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            C
          </div>
          <div>
            <h1>CarbonLedger</h1>
            <p>Blockchain carbon credit registry</p>
          </div>
        </div>

        {chainState === "ready" && (
          <div className="account-box">
            <label htmlFor="account">Account</label>
            <select
              id="account"
              value={accountKey}
              onChange={(e) => setAccountKey(e.target.value)}
              disabled={busy}
            >
              {DEMO_ACCOUNTS.map((item) => (
                <option key={item.index} value={String(item.index)}>
                  {item.name}
                </option>
              ))}
              <option value="metamask">MetaMask wallet…</option>
            </select>
            <div className="account-meta">
              <span className="mono">{short(account)}</span>
              {isAdmin && <span className="chip admin">Admin</span>}
              {!isAdmin && isAuditor && <span className="chip auditor">Auditor</span>}
              {!isAdmin && !isAuditor && <span className="chip member">Member</span>}
            </div>
          </div>
        )}
      </header>

      <main className="content">
        {chainState === "loading" && (
          <div className="panel setup">
            <h2>Connecting to the local chain…</h2>
          </div>
        )}

        {(chainState === "missing" || chainState === "error") && setupScreen}

        {chainState === "ready" && (
          <>
            {selectedDemo ? (
              <div className="strip">
                <strong>Demo mode:</strong> {selectedDemo.name} — {selectedDemo.note}{" "}
                These are public Hardhat test accounts. Use them only on a local chain.
              </div>
            ) : (
              <div className="strip">
                <strong>MetaMask mode:</strong> use a wallet set to chain ID{" "}
                {EXPECTED_CHAIN_ID} (local Hardhat node).
              </div>
            )}

            <section className="stats">
              <div className="stat">
                <span className="stat-label">Credits issued</span>
                <span className="stat-value">{totals.issued.toString()}</span>
                <span className="stat-note">1 credit = 1 tonne of CO₂</span>
              </div>
              <div className="stat">
                <span className="stat-label">Available to use</span>
                <span className="stat-value">{available.toString()}</span>
                <span className="stat-note">Not listed, not retired</span>
              </div>
              <div className="stat">
                <span className="stat-label">In marketplace</span>
                <span className="stat-value">{totals.listed.toString()}</span>
                <span className="stat-note">
                  Held by the contract for {activeListings} listing
                  {activeListings === 1 ? "" : "s"}
                </span>
              </div>
              <div className="stat retired">
                <span className="stat-label">Retired forever</span>
                <span className="stat-value">{totals.retired.toString()}</span>
                <span className="stat-note">Real emission cuts</span>
              </div>
            </section>

            {notice && (
              <div className={`notice ${notice.type}`} role="status">
                {notice.text}
              </div>
            )}

            <nav className="tabs" role="tablist">
              <button
                className={tab === "projects" ? "tab active" : "tab"}
                onClick={() => setTab("projects")}
              >
                Projects <span>{projects.length}</span>
              </button>
              <button
                className={tab === "market" ? "tab active" : "tab"}
                onClick={() => setTab("market")}
              >
                Marketplace <span>{activeListings}</span>
              </button>
              <button
                className={tab === "credits" ? "tab active" : "tab"}
                onClick={() => setTab("credits")}
              >
                My credits
              </button>
              <button
                className={tab === "activity" ? "tab active" : "tab"}
                onClick={() => setTab("activity")}
              >
                Activity <span>{events.length}</span>
              </button>
            </nav>

            {busy && <div className="busy">Sending the transaction. Wait for the next block…</div>}

            {/* ------------------------- PROJECTS ------------------------- */}
            {tab === "projects" && (
              <div className="tab-body">
                <form className="panel form" onSubmit={handleRegister}>
                  <h3>Register a green project</h3>
                  <p className="hint">
                    The account that registers a project becomes its producer. An
                    auditor must verify it before credits are issued.
                  </p>
                  <div className="form-grid">
                    <label>
                      Project name
                      <input
                        value={projectForm.name}
                        onChange={(e) =>
                          setProjectForm({ ...projectForm, name: e.target.value })
                        }
                        placeholder="Pune Rooftop Solar"
                      />
                    </label>
                    <label>
                      Type
                      <select
                        value={projectForm.projectType}
                        onChange={(e) =>
                          setProjectForm({ ...projectForm, projectType: e.target.value })
                        }
                      >
                        {PROJECT_TYPES.map((type) => (
                          <option key={type}>{type}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Location
                      <input
                        value={projectForm.location}
                        onChange={(e) =>
                          setProjectForm({ ...projectForm, location: e.target.value })
                        }
                        placeholder="Pune, Maharashtra"
                      />
                    </label>
                    <label>
                      Capacity (tonnes of CO₂ per year)
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={projectForm.capacity}
                        onChange={(e) =>
                          setProjectForm({ ...projectForm, capacity: e.target.value })
                        }
                        placeholder="120"
                      />
                    </label>
                  </div>
                  <button className="btn primary" type="submit" disabled={busy}>
                    Register project
                  </button>
                </form>

                {projects.length === 0 && (
                  <div className="panel empty">
                    No projects yet. Register the first green project with the form above.
                  </div>
                )}

                <div className="cards">
                  {projects.map((project) => {
                    const status = statusName(project.status);
                    const issued = Number(project.creditsIssued);
                    const cap = Number(project.capacityTonnes);
                    const percent = cap > 0 ? Math.min(100, Math.round((issued / cap) * 100)) : 0;
                    const left = project.capacityTonnes - project.creditsIssued;
                    const isPending = Number(project.status) === 0;
                    const isVerified = Number(project.status) === 1;
                    return (
                      <article className="card" key={String(project.id)}>
                        <div className="card-head">
                          <div>
                            <span className="pid">Project #{project.id.toString()}</span>
                            <h3>{project.name}</h3>
                          </div>
                          <span className={`pill ${status.toLowerCase()}`}>{status}</span>
                        </div>
                        <p className="meta">
                          {project.projectType} · {project.location}
                        </p>
                        <p className="meta">
                          Producer <span className="mono">{short(project.producer)}</span>
                        </p>
                        <div className="bar" aria-label="Credits issued against capacity">
                          <div style={{ width: `${percent}%` }} />
                        </div>
                        <p className="meta">
                          {project.creditsIssued.toString()} of{" "}
                          {project.capacityTonnes.toString()} credits issued
                        </p>

                        {isPending && isAuditor && (
                          <div className="actions">
                            <button
                              className="btn primary"
                              disabled={busy}
                              onClick={() =>
                                runAction(`Project #${project.id} is verified.`, (s) =>
                                  withSigner(s).verifyProject(project.id)
                                )
                              }
                            >
                              Verify
                            </button>
                            <button
                              className="btn ghost danger"
                              disabled={busy}
                              onClick={() =>
                                runAction(`Project #${project.id} is rejected.`, (s) =>
                                  withSigner(s).rejectProject(project.id)
                                )
                              }
                            >
                              Reject
                            </button>
                          </div>
                        )}

                        {isPending && !isAuditor && (
                          <p className="hint">
                            Switch to the Auditor account to verify this project.
                          </p>
                        )}

                        {isVerified && isAuditor && left > 0n && (
                          <div className="actions">
                            <input
                              className="inline-input"
                              type="number"
                              min="1"
                              step="1"
                              placeholder={`Up to ${left.toString()}`}
                              value={issueAmounts[String(project.id)] ?? ""}
                              onChange={(e) =>
                                setIssueAmounts((m) => ({
                                  ...m,
                                  [String(project.id)]: e.target.value,
                                }))
                              }
                            />
                            <button
                              className="btn primary"
                              disabled={busy}
                              onClick={() => handleIssue(project)}
                            >
                              Issue credits
                            </button>
                          </div>
                        )}

                        {isVerified && left === 0n && (
                          <p className="hint">All credits for this project are issued.</p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ------------------------ MARKETPLACE ------------------------ */}
            {tab === "market" && (
              <div className="tab-body">
                <form className="panel form" onSubmit={handleList}>
                  <h3>Sell your credits</h3>
                  <p className="hint">
                    Listed credits move into the contract until a buyer takes them.
                    You have <strong>{balance.toString()}</strong> available credits.
                  </p>
                  <div className="form-grid two">
                    <label>
                      Credits to sell
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={listForm.amount}
                        onChange={(e) => setListForm({ ...listForm, amount: e.target.value })}
                        placeholder="10"
                      />
                    </label>
                    <label>
                      Price per credit (ETH)
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={listForm.price}
                        onChange={(e) => setListForm({ ...listForm, price: e.target.value })}
                        placeholder="0.002"
                      />
                    </label>
                  </div>
                  <button className="btn primary" type="submit" disabled={busy}>
                    Put on sale
                  </button>
                </form>

                {listings.length === 0 && (
                  <div className="panel empty">
                    No listings yet. A producer can list credits above.
                  </div>
                )}

                <div className="cards">
                  {sortedListings.map((listing) => {
                    const isSeller =
                      account && listing.seller.toLowerCase() === account.toLowerCase();
                    const buyAmount = buyAmounts[String(listing.id)] ?? "";
                    const parsed = Number(buyAmount);
                    const cost =
                      Number.isFinite(parsed) && parsed > 0 && Number.isInteger(parsed)
                        ? BigInt(parsed) * listing.pricePerCredit
                        : null;
                    return (
                      <article className="card" key={String(listing.id)}>
                        <div className="card-head">
                          <div>
                            <span className="pid">Listing #{listing.id.toString()}</span>
                            <h3>{fmtEth(listing.pricePerCredit)} ETH per credit</h3>
                          </div>
                          <span className={`pill ${listing.active ? "verified" : "closed"}`}>
                            {listing.active ? "Active" : "Closed"}
                          </span>
                        </div>
                        <p className="meta">
                          Seller <span className="mono">{short(listing.seller)}</span>
                          {isSeller ? " (you)" : ""}
                        </p>
                        <p className="meta">
                          {listing.remaining.toString()} of {listing.amount.toString()}{" "}
                          credits still for sale
                        </p>

                        {listing.active && (
                          <div className="actions">
                            <input
                              className="inline-input"
                              type="number"
                              min="1"
                              step="1"
                              placeholder={`Up to ${listing.remaining.toString()}`}
                              value={buyAmount}
                              onChange={(e) =>
                                setBuyAmounts((m) => ({
                                  ...m,
                                  [String(listing.id)]: e.target.value,
                                }))
                              }
                            />
                            <button
                              className="btn primary"
                              disabled={busy}
                              onClick={() => handleBuy(listing)}
                            >
                              Buy{cost !== null ? ` for ${fmtEth(cost)} ETH` : ""}
                            </button>
                            {isSeller && (
                              <button
                                className="btn ghost danger"
                                disabled={busy}
                                onClick={() =>
                                  runAction(`Listing #${listing.id} cancelled.`, (s) =>
                                    withSigner(s).cancelListing(listing.id)
                                  )
                                }
                              >
                                Cancel listing
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ------------------------- MY CREDITS ------------------------- */}
            {tab === "credits" && (
              <div className="tab-body">
                <div className="balance-row">
                  <div className="panel balance">
                    <span className="stat-label">Your available credits</span>
                    <span className="balance-value">{balance.toString()}</span>
                    <span className="stat-note">
                      <span className="mono">{short(account)}</span> can sell or retire these.
                      Listed credits are held by the contract.
                    </span>
                  </div>

                  <form className="panel form" onSubmit={handleRetire}>
                    <h3>Retire credits forever</h3>
                    <p className="hint">
                      Retiring removes credits from your balance for good. This is
                      how a company claims a real cut in its emissions. No one can
                      sell or move a retired credit again.
                    </p>
                    <div className="form-grid two">
                      <label>
                        Credits to retire
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={retireForm.amount}
                          onChange={(e) =>
                            setRetireForm({ ...retireForm, amount: e.target.value })
                          }
                          placeholder="4"
                        />
                      </label>
                      <label>
                        Reason
                        <input
                          value={retireForm.reason}
                          onChange={(e) =>
                            setRetireForm({ ...retireForm, reason: e.target.value })
                          }
                          placeholder="Offset for company travel, 2026"
                        />
                      </label>
                    </div>
                    <button className="btn primary" type="submit" disabled={busy}>
                      Retire credits
                    </button>
                  </form>
                </div>

                <div className="panel">
                  <h3>Retirement records</h3>
                  {newestRetirements.length === 0 ? (
                    <p className="hint">No credits have been retired yet.</p>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>ID</th>
                            <th>Account</th>
                            <th>Credits</th>
                            <th>Reason</th>
                            <th>Time</th>
                          </tr>
                        </thead>
                        <tbody>
                          {newestRetirements.map((record) => (
                            <tr key={String(record.id)}>
                              <td>#{record.id.toString()}</td>
                              <td className="mono">{short(record.account)}</td>
                              <td>{record.amount.toString()}</td>
                              <td>{record.reason}</td>
                              <td>{formatTime(record.timestamp)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* -------------------------- ACTIVITY --------------------------- */}
            {tab === "activity" && (
              <div className="panel">
                <h3>Activity log</h3>
                <p className="hint">
                  Every event comes from a contract log on the chain. The chain keeps
                  these records forever.
                </p>
                {events.length === 0 ? (
                  <p className="hint">No events yet.</p>
                ) : (
                  <ul className="feed">
                    {events.map((event) => (
                      <li key={event.key}>
                        <span className="dot" />
                        <div className="feed-body">
                          <span className="feed-title">{event.title}</span>
                          <span className="feed-detail">{event.detail}</span>
                        </div>
                        <span className="feed-time">
                          Block {event.blockNumber}
                          {event.time ? ` · ${formatTime(event.time)}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <footer className="footer">
        CarbonLedger · BSc Blockchain Technology project · contract{" "}
        <span className="mono">{short(CONTRACT_ADDRESS)}</span>
      </footer>
    </div>
  );
}

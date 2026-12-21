# CarbonLedger — Blockchain-Based Carbon Credit Registry

BSc Blockchain Technology project (Savitribai Phule Pune University, 2024–2025).
Author: Shrushti Ganesh Jagadale (Roll No: BSC25BCT89). Guide: Assistant Prof. Sahil Shaikh.

## 1. Project idea

Carbon credits are permits that allow a company to emit one tonne of carbon
dioxide. Companies buy these credits from green projects: solar plants, tree
plantations, biogas units and so on. Today the market has three problems:

- **Double counting:** the same credit can be sold more than once.
- **Weak records:** buyers can not check who issued a credit and who used it.
- **No access for small projects:** a farmer or a small solar owner can not reach
  a buyer without brokers.

CarbonLedger puts the credit registry on a blockchain. A green project owner
registers the project. An approved auditor checks it and issues credits (1 credit
= 1 tonne of CO₂). Credits go on sale. A company buys them and **retires** them
forever. A retired credit can never be sold or moved again. Every step is a
public, permanent event on the chain.

## 2. Why this project is important

- Climate action needs a trusted market. A shared ledger makes cheating hard.
- A retired credit is proof of a real emission cut. No one can reuse it.
- The rules live in a smart contract. No middleman can change them later.
- Small green projects can list credits directly for any buyer.

## 3. Users and roles

| Role | What they do |
| --- | --- |
| Registry admin | Deploys the contract and adds or removes auditors. |
| Auditor | Checks projects (verify or reject) and issues credits. |
| Producer | Registers a green project, receives credits, lists them for sale. |
| Buyer | Buys credits from the marketplace and retires them. |

## 4. Main rules in the smart contract

1. Only an auditor can verify a project. Only a **verified** project earns credits.
2. A project can not receive more credits than its stated capacity.
3. Listed credits are held by the contract. A seller can not sell the same
   credits twice.
4. A buyer must send the exact price: `amount × price per credit`.
5. Retired credits leave the balance forever and get a public record.
6. The accounting always holds:
   `total issued = available balances + credits in listings + credits retired`.

## 5. Tech stack

- Solidity 0.8.39 — smart contract (`contracts/CarbonLedger.sol`)
- Hardhat 3 with Mocha, Chai and Ethers.js v6 — compile, tests, local chain
- React 19 with Vite and Ethers.js v6 — web app (`frontend/`)
- MetaMask (optional) — browser wallet
- Local Hardhat test accounts — demo sign-in without a wallet

## 6. How to run the project

Open the `carbonledger` folder. Run each step in order.

```bash
npm install                 # install contract tools
npm test                    # run the 12 contract tests
npm run node                # terminal 1: start the local chain on port 8545
npm run seed                # terminal 2: deploy the contract and add demo data
cd frontend && npm install && npm run dev   # terminal 3: start the web app
```

Open the URL that Vite prints (default `http://localhost:3000`).

- The front-end talks to the node through `/rpc`, which Vite forwards to
  `http://127.0.0.1:8545`.
- `npm run seed` writes the contract address and ABI to
  `frontend/src/deployment.json`. Restart or reload the web app after a new seed.
- The demo data: 2 verified projects with credits, 1 pending project, 2 listings,
  and 4 retired credits.
- `npm run seed` deploys a fresh contract on each run. Restart the node to reset
  the chain completely.

## 7. Demo accounts in the web app

The app uses the standard Hardhat test accounts. These keys are public and hold
no real money. Use them only on a local chain.

| Account | Address | Use in the demo |
| --- | --- | --- |
| 0 | `0xf39F…2266` | Registry admin and auditor |
| 1 | `0x7099…79C8` | Auditor |
| 2 | `0x3C44…93BC` | Solar producer |
| 3 | `0x90F7…b906` | Company buyer |
| 4 | `0x15d3…6A65` | Tree producer |
| 5 | `0x9965…A4dc` | Second buyer |

To use MetaMask instead, add a network with RPC `http://127.0.0.1:8545`, chain ID
`31337`, and import one of the test keys from the node output. Then pick
"MetaMask wallet…" in the app.

## 8. A short demo script

1. As **Solar producer**, open Projects and register a new project.
2. Switch to **Auditor**. Verify the new project and issue 20 credits.
3. Switch back to **Solar producer**. On Marketplace, list 10 credits at 0.002 ETH.
4. Switch to **Company buyer**. Buy 5 credits from the listing.
5. Open **My credits** and retire 2 credits with a reason. The retired count goes
   up and the record appears in the table.
6. Open **Activity** to show every step as a chain event.

## 9. Test cases (for the report)

| # | Test | Expected result |
| --- | --- | --- |
| 1 | Deploy contract | Deployer is admin and auditor |
| 2 | Non-admin calls `setAuditor` | Reverts: "Only admin can do this" |
| 3 | Register project | Event `ProjectRegistered`, status Pending |
| 4 | Register with empty name or zero capacity | Reverts |
| 5 | Non-auditor verifies project | Reverts: "Only auditor can do this" |
| 6 | Auditor verifies then verifies again | First passes, second reverts |
| 7 | Issue credits to a pending project | Reverts: "Project is not verified" |
| 8 | Issue credits above capacity | Reverts: "Exceeds project capacity" |
| 9 | List more credits than balance | Reverts: "Not enough credits" |
| 10 | Buy with wrong payment | Reverts: "Wrong payment" |
| 11 | Buy more than remaining | Reverts: "Invalid amount" |
| 12 | Seller cancels listing | Unsold credits return to seller |
| 13 | Retire more than balance | Reverts: "Not enough credits" |
| 14 | Issue, list, buy, retire | Total issued = balances + listed + retired |

`npm test` covers all of these (12 test cases, 14 checks).

## 10. Folder structure

```
carbonledger/
  contracts/CarbonLedger.sol   Smart contract
  test/CarbonLedger.ts         Mocha + Chai tests
  scripts/seed.ts              Deploy + demo data + write ABI for front-end
  hardhat.config.ts            Hardhat 3 config
  frontend/
    index.html
    vite.config.js             Port 3000 + /rpc proxy to the local node
    src/App.jsx                All screens and actions
    src/chain.js               RPC URL, demo accounts, helpers
    src/deployment.json        Address + ABI (written by the seed script)
    src/styles.css             Styles
```

## 11. Project report

The full report is in `report/`:

- `report/CarbonLedger_Project_Report.docx` — final report (title page, abstract,
  acknowledgment, contents, lists of figures and tables, chapters 1 to 8,
  references)
- `report/CarbonLedger_Report.md` — report source in Markdown
- `report/figures/` — diagrams and application screenshots
- `report/draw_diagrams.py` — redraws the diagrams
- `report/build_report.py` — rebuilds the .docx from the Markdown source

## 12. Future scope

- Multiple credit types (per project or per year) as separate tokens.
- Document upload for project reports, with only the file hash on chain.
- A verifier marketplace with stakes and penalties for wrong audits.
- Connect to a testnet (Sepolia) and add a subgraph or indexer for faster reads.
- Government or company single sign-on and role-based dashboards.

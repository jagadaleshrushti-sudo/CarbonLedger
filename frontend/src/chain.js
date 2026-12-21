import { ethers } from "ethers";
import deployment from "./deployment.json";

// Address and ABI are written by scripts/seed.ts after each deploy.
export const CONTRACT_ADDRESS = deployment.address;
export const CONTRACT_ABI = deployment.abi;
export const EXPECTED_CHAIN_ID = deployment.chainId ?? 31337;

// The Vite dev server forwards /rpc to the local Hardhat node (127.0.0.1:8545).
// One origin keeps the app simple and lets the preview work through one port.
export const RPC_URL = new URL("/rpc", window.location.origin).href;

// Standard Hardhat test accounts. These keys are public and hold no real money.
export const DEMO_MNEMONIC =
  "test test test test test test test test test test test junk";

export const DEMO_ACCOUNTS = [
  { index: 0, name: "Registry admin", note: "Deploys the contract and can add auditors." },
  { index: 1, name: "Auditor", note: "Checks projects and issues credits." },
  { index: 2, name: "Solar producer", note: "Registers a project and sells its credits." },
  { index: 3, name: "Company buyer", note: "Buys credits and retires them." },
  { index: 4, name: "Tree producer", note: "Owns the second green project." },
  { index: 5, name: "Second buyer", note: "Another company account." },
];

// Build a signer for one of the local demo accounts.
export function demoWallet(provider, index) {
  const mnemonic = ethers.Mnemonic.fromPhrase(DEMO_MNEMONIC);
  const wallet = ethers.HDNodeWallet.fromMnemonic(
    mnemonic,
    `m/44'/60'/0'/0/${index}`
  );
  return wallet.connect(provider);
}

// 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 -> 0xf39F…81F0? 
export function short(address) {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

// 2000000000000000 wei -> "0.002"
export function fmtEth(wei) {
  const text = ethers.formatEther(wei);
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

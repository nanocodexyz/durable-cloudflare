import { HandRelay, McpListings, PlanVault, PublicLimit, RelayContainer, SessionPool } from "nanocode-ts/cloudflare/objects";
import interpreter from "nanocode-ts/interpreter.wasm";
import psh from "nanocode-ts/psh.wasm";
import pythonModule from "nanocode-ts/python.wasm";
import { createApp } from "./app";
import { wallets } from "./wallets";

// Single-script local dev bundle (wrangler dev): includes every WASM module and Durable Object class in one Worker.
const { handler, nanocode } = createApp({ interpreter, psh, pythonModule });
export const { AgentSession } = nanocode;
export const { Wallet } = wallets;
export { HandRelay, McpListings, PlanVault, PublicLimit, RelayContainer, SessionPool };

export default handler;

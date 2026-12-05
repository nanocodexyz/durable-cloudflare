import { HandRelay, McpListings, PlanVault, PublicLimit, RelayContainer, SessionPool } from "nanocode-ts/cloudflare";
import python from "nanocode-ts/python.wasm";
import { create } from "./app";
import { wallets } from "./wallets";

// One script with everything: the Worker, its runner wasm and every Durable Object class.
const { handler, nanocode } = create(python);
export const { AgentSession } = nanocode;
export const { Wallet } = wallets;
export { HandRelay, McpListings, PlanVault, PublicLimit, RelayContainer, SessionPool };

export default handler;

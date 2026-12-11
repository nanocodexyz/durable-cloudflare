import { createApp } from "./app";

// Edge front Worker: agent WASM only (~16 MiB), delegating workspace tools to SANDBOX and Durable Objects to objects.ts.
const { handler, nanocode } = createApp();
export const { SessionRunner } = nanocode;

export default handler;

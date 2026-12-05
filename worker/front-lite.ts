import { create } from "./app";

// The split deployment's Worker without python.wasm (wrangler.front-lite.jsonc): python3 runs on the
// Python Worker (worker/python.ts) over PYTHON, so an isolate here compiles half the wasm.
const { handler, nanocode } = create();
export const { SessionRunner } = nanocode;

export default handler;

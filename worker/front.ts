import python from "nanocode-ts/python.wasm";
import { create } from "./app";

// The Worker of the split deployment: the domain, the runner wasm and SessionRunner, with every
// Durable Object bound by script_name from the objects script (worker/objects.ts).
const { handler, nanocode } = create(python);
export const { SessionRunner } = nanocode;

export default handler;

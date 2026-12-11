import * as Sandbox from "nanocode-ts/cloudflare/sandbox";
import interpreter from "nanocode-ts/interpreter.wasm";
import { Env as MachinesEnv } from "nanocode-ts/machines/cloudflare";
import psh from "nanocode-ts/psh.wasm";
import type { Env } from "./env";

export const { SandboxRunner, default: handler } = Sandbox.create<Env>({
  fetch: (account, env) => MachinesEnv.paying(env, { account }),
  interpreter,
  psh,
  python: env => env.PYTHON,
});

export default handler;

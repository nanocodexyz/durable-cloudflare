import * as Sandbox from "nanocode-ts/cloudflare/sandbox";
import interpreter from "nanocode-ts/interpreter.wasm";
import * as MachinesEnv from "nanocode-ts/machines/cloudflare/env";
import psh from "nanocode-ts/psh.wasm";
import type { Env } from "./env";

function r2Blobs(bucket: R2Bucket | undefined) {
  if (!bucket) return undefined;
  return {
    async get(digest: string): Promise<Uint8Array | null> {
      const object = await bucket.get(digest);
      return object ? new Uint8Array(await object.arrayBuffer()) : null;
    },
    async put(digest: string, data: Uint8Array): Promise<void> {
      await bucket.put(digest, data);
    },
  };
}

export const { SandboxRunner, default: handler } = Sandbox.create<Env>({
  blobs: (_account, env) => r2Blobs(env.SANDBOX_BLOBS),
  fetch: (account, env) => MachinesEnv.paying(env, { account }),
  interpreter,
  psh,
  python: env => env.PYTHON,
});

export default handler;

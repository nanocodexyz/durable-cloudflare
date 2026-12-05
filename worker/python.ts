import { WorkerEntrypoint } from "cloudflare:workers";
import { type Python as Types, PythonSci } from "nanocode-ts/bash";
import python from "nanocode-ts/python.wasm";

// python3 for the Worker, opt-in: it uses this script over its PYTHON binding only when PYTHON_REMOTE
// is "1" (wrangler.python.jsonc; scripts/deploy.ts does not deploy it). The Worker passes its spawn as
// a function stub, so the commands a script starts with subprocess or os.system run back in the
// Worker's shell, on its workspace.

interface Env {
  ASSETS: Fetcher;
}

let image: Promise<Uint8Array> | undefined;

function data(env: Env): Promise<Uint8Array> {
  image ??= env.ASSETS.fetch("https://assets.invalid/nanocode-ts/python.data").then(async response => {
    if (!response.ok) throw new Error("ASSETS answered " + response.status + " for python.data");
    return new Uint8Array(await response.arrayBuffer());
  });
  image.catch(() => (image = undefined));
  return image;
}

export class Python extends WorkerEntrypoint<Env> {
  run(request: Types.SciRequest, spawn?: Types.Spawn) {
    return PythonSci.run(request, { module: python, data: () => data(this.env), spawn });
  }
}

export default {
  fetch: (request, env) => PythonSci.serve(request, { module: python, data: () => data(env) }),
} satisfies ExportedHandler<Env>;

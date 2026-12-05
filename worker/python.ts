import { PythonSci } from "nanocode-ts/bash";
import python from "nanocode-ts/python.wasm";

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

export default {
  fetch: (request, env) => PythonSci.serve(request, { module: python, data: () => data(env) }),
} satisfies ExportedHandler<Env>;

import * as App from "nanocode-ts/cloudflare/app";
import { Gateway, Pool } from "nanocode-ts/cloudflare/app";
import { Tempo } from "nanocode-ts/machines";
import resumeModule from "nanocode-ts/nanocode_resume.wasm";
import wasm from "nanocode-ts/nanocode_wasm.wasm";
import { admitPublic, kvListings, serveDemoRoute, withTiming } from "./demo";
import type { Env } from "./env";
import { CLAUDE_MODELS } from "./models";
import { charge } from "./tools";
import { ACCOUNT, account, owner, visitor, VISITOR, wallets } from "./wallets";

const PUBLIC_ACCOUNT = "public";

async function authenticate(request: Request, env: Env): Promise<string | null> {
  if (await owner(request, env)) return ACCOUNT;
  if (env.CHAT_PUBLIC !== "1") return null;
  const query = new URL(request.url).searchParams.get("visitor");
  return (await visitor(request)) ?? (query ? await visitor(new Request(request.url, { headers: { [VISITOR]: query } })) : null) ?? PUBLIC_ACCOUNT;
}

export interface LocalWorkspace {
  interpreter?: WebAssembly.Module;
  psh?: WebAssembly.Module;
  pythonModule?: WebAssembly.Module;
}

// Reference Cloudflare Worker for nanocode-ts:
// - worker/front.ts: agent runtime WASM only (~16 MiB, 0 secrets; no python/psh/interpreter WASM)
// - worker/sandbox.ts: psh.wasm + interpreter.wasm + cached SqlFileSystem (woken lazily on bash/wasm calls)
// - worker/python.ts: python.wasm + python.data (woken lazily on python3 calls)
// - worker/objects.ts: Durable Objects (0 WASM, ~1.4 MiB, local colo placement, holds secrets)
export function createApp(local?: LocalWorkspace) {
  const nanocode = App.create<Env>({
    activeCacheMs: 30_000,
    authenticate,
    chaos: true,
    egress: wallets.egress(env =>
      Gateway.create(env.AI, {
        id: env.AI_GATEWAY_ID,
        serviceTier: env.OPENAI_SERVICE_TIER,
        firstByteMs: Number(env.MODEL_FIRST_BYTE_MS) || undefined,
      }),
    ),
    limits: session => (session.provider === "claude" && session.model && !CLAUDE_MODELS.has(session.model) ? { max_tokens: Tempo.outputTokens } : undefined),
    module: wasm,
    payers: ["deployment", "plan", "wallet"],
    plans: { vault: env => env.PLANS, relay: env => env.RELAY, account },
    resumeModule,
    retainedTurns: 8,
    tools: charge,
    workspace: {
      ...(local?.interpreter ? { interpreter: local.interpreter } : {}),
      ...(local?.psh ? { psh: local.psh } : {}),
      ...(local?.pythonModule ? { pythonModule: local.pythonModule } : {}),
      python: env => env.PYTHON,
      sandbox: env => env.SANDBOX,
    },
    ...wallets.nanocode,
    ...(wallets.nanocode.mcp ? { mcp: { ...wallets.nanocode.mcp, store: kvListings } } : {}),
  });

  const handler = {
    async scheduled(_controller, env) {
      if (env.SESSION_POOL) await Pool.warm(env.SESSION_POOL);
    },
    async fetch(request, env, ctx) {
      const demo = serveDemoRoute(request, env);
      if (demo) return demo;
      const started = performance.now();
      const { refused, request: forwarded } = await admitPublic(request, env);
      const admitted = performance.now();
      const response = refused ?? (await wallets.fetch(forwarded, env)) ?? (await nanocode.fetch(forwarded, env, ctx));
      return withTiming(response, started, admitted);
    },
  } satisfies ExportedHandler<Env>;

  return { handler, nanocode };
}

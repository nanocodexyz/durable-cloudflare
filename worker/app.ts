import { App, Gateway, Pool } from "nanocode-ts/cloudflare";
import { Tempo } from "nanocode-ts/machines";
import pshModule from "nanocode-ts/psh.wasm";
import pythonModule from "nanocode-ts/python.wasm";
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

// Reference Cloudflare Worker for nanocode-ts:
// - worker/front.ts runs the agent, Code Mode, shell/git/python, and SSE streaming in the caller's edge colo (no secrets)
// - worker/objects.ts holds the Durable Objects (0 WASM, ~1.4 MiB) so session DOs wake locally in milliseconds
export const nanocode = App.create<Env>({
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
  payers: ["deployment", "plan", "wallet"],
  plans: { vault: env => env.PLANS, relay: env => env.RELAY, account },
  retainedTurns: 8,
  tools: charge,
  workspace: { psh: pshModule, pythonModule },
  ...wallets.nanocode,
  ...(wallets.nanocode.mcp ? { mcp: { ...wallets.nanocode.mcp, store: kvListings } } : {}),
});

export const handler = {
  async scheduled(_controller, env) {
    if (env.SESSION_POOL) await Pool.warm(env.SESSION_POOL);
  },
  async fetch(request, env, ctx) {
    const demo = serveDemoRoute(request, env);
    if (demo) return demo;
    const started = performance.now();
    const refused = await admitPublic(request, env);
    const admitted = performance.now();
    const response = refused ?? (await wallets.fetch(request, env)) ?? (await nanocode.fetch(request, env, ctx));
    return withTiming(response, started, admitted);
  },
} satisfies ExportedHandler<Env>;

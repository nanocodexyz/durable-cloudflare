import { Remote } from "nanocode-ts";
import { PythonSci } from "nanocode-ts/bash";
import { App, Gateway, Limit, Pool, Relay } from "nanocode-ts/cloudflare";
import { Tempo } from "nanocode-ts/machines";
import * as Account from "nanocode-ts/machines/server";
import type { Env } from "./env";
import { CLAUDE_MODELS, PLAN_MODELS, PUBLIC_MODELS } from "./models";
import { charge } from "./tools";
import { ACCOUNT, account, owner, visitor, VISITOR, wallets } from "./wallets";
import pshModule from "nanocode-ts/psh.wasm";

const THEMES = new Map([["claude", "/claude"], ["codex", "/chatgpt"], ["nanocode", "/nanocode"]]);
const PUBLIC_ACCOUNT = "public";
const PUBLIC_PROMPT_CHARACTERS = 2000;
const PUBLIC_ROUTE = /^\/(?:sessions\/[^/]+\/(?:turns(?:\/[^/]+(?:\/cancel)?)?|events|crash|warm|hands(?:\/[^/]+)?|files(?:\/.+)?|blobs\/[^/]+)|v1\/(?:keys|me)|api\/device\/(?:code|token)|plans(?:\/(?:claude|codex)(?:\/(?:sign-in|complete))?)?)$/;

async function visiting(request: Request): Promise<string | null> {
  const query = new URL(request.url).searchParams.get("visitor");
  return await visitor(request) ?? (query ? await visitor(new Request(request.url, { headers: { [VISITOR]: query } })) : null);
}

async function authenticate(request: Request, env: Env): Promise<string | null> {
  if (await owner(request, env)) return ACCOUNT;
  return env.CHAT_PUBLIC === "1" ? await visiting(request) ?? PUBLIC_ACCOUNT : null;
}

function refuse(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

const ARCHIVE = /^\/api\/github\/([\w.-]+)\/([\w.-]+)\/(.+)$/;

async function archive(pathname: string): Promise<Response> {
  const match = ARCHIVE.exec(pathname);
  if (!match) return refuse("use /api/github/OWNER/REPO/REF", 404);
  const upstream = await fetch(`https://codeload.github.com/${match[1]}/${match[2]}/tar.gz/${match[3]}`, { headers: { "user-agent": "nanocode-cloudflare-durable" } });
  return new Response(upstream.body, { headers: { "cache-control": "public, max-age=300", "content-type": upstream.headers.get("content-type") ?? "application/x-gzip" }, status: upstream.status });
}

async function admit(request: Request, env: Env): Promise<Response | undefined> {
  const { pathname } = new URL(request.url);
  if (pathname === "/health") return;
  if (!PUBLIC_ROUTE.test(pathname)) return refuse("this route needs the access token", 403);
  if (/\/hands(?:\/[^/]+)?$/.test(pathname) && request.headers.get("upgrade")?.toLowerCase() === "websocket" && !Remote.bearerToken(request)?.startsWith("nch_")) return refuse("hands attach with the session's hand token", 403);
  if (!(await env.PUBLIC_RATE.limit({ key: Limit.client(request.headers.get("cf-connecting-ip")!) })).success) return refuse("too many requests, try again in a minute", 429);
  if (request.method !== "POST" || !/\/(?:turns|warm)$/.test(pathname)) return;
  const body = await request.clone().json().catch(() => undefined) as { model?: unknown; payer?: unknown; prompt?: unknown; provider?: unknown; thinking?: unknown } | undefined;
  if (typeof body?.prompt === "string" && body.prompt.length > PUBLIC_PROMPT_CHARACTERS) return refuse(`prompts are limited to ${PUBLIC_PROMPT_CHARACTERS} characters`, 413);
  const provider = body?.provider ?? "claude";
  const model = String(body?.model ?? (provider === "codex" ? "gpt-6.1-sol" : env.CLAUDE_MODEL ?? "claude-opus-5-5"));
  const payer = body?.payer;
  if (payer === "wallet") return provider === "claude" || provider === "codex" ? undefined : refuse("provider is claude or codex", 400);
  const open = PUBLIC_MODELS[model];
  const fits = open?.provider === provider && (body?.thinking === undefined || open.efforts.includes(String(body.thinking)));
  const planned = payer === "plan" || (payer === undefined && !fits && await onPlan(request, env, provider));
  const catalog = payer === "plan" ? PLAN_MODELS : planned ? { ...PUBLIC_MODELS, ...PLAN_MODELS } : PUBLIC_MODELS;
  const allowed = catalog[model];
  if (!allowed || allowed.provider !== provider) return refuse(payer === "plan" ? `your plan serves ${Object.keys(catalog).join(", ")}` : `this deployment serves ${Object.keys(catalog).join(", ")}, and more with Tempo ID or your own ChatGPT or Claude plan`, 403);
  if (body?.thinking !== undefined && !allowed.efforts.includes(String(body.thinking))) return refuse(`${model} takes ${allowed.efforts.join(", ")}`, 403);
}

async function onPlan(request: Request, env: Env, provider: unknown): Promise<boolean> {
  const name = await visitor(request);
  if (!name || (provider !== "claude" && provider !== "codex")) return false;
  return await env.PLANS.get(env.PLANS.idFromName(name)).signedIn(provider).catch(() => false);
}

// One Worker of this deployment. With pythonModule, python3 runs in this isolate unless PYTHON_REMOTE is
// "1" and PYTHON is bound (worker/python.ts); without it the script holds no python.wasm (30 MB of its
// 60 MB) and python3 runs only on the Python Worker over PYTHON.
export function create(pythonModule?: WebAssembly.Module) {
const remote = (env: Env) => env.PYTHON && (pythonModule === undefined || env.PYTHON_REMOTE === "1") ? { ...PythonSci.rpc(env.PYTHON), mode: "all" as const } : undefined;
const nanocode = App.create<Env>({
  activeCacheMs: 30_000,
  authenticate,
  egress: wallets.egress(env => Gateway.create(env.AI, { id: env.AI_GATEWAY_ID, serviceTier: env.OPENAI_SERVICE_TIER, firstByteMs: Number(env.MODEL_FIRST_BYTE_MS) || undefined })),
  limits: session => session.provider === "claude" && session.model && !CLAUDE_MODELS.has(session.model) ? { max_tokens: Tempo.outputTokens } : undefined,
  payers: ["deployment", "plan", "wallet"],
  plans: { vault: env => env.PLANS, relay: env => env.RELAY, account },
  retainedTurns: 8,
  tools: charge,
  chaos: true,
  gateSnapshots: true,
  workspace: { psh: pshModule, pythonModule: pythonModule ?? false, pythonSci: remote },
  ...wallets.nanocode,
  ...(wallets.nanocode.mcp ? { mcp: { ...wallets.nanocode.mcp, store: env => ({ get: key => env.MCP_LISTINGS_KV.get(key, { cacheTtl: Number(env.MCP_LISTING_CACHE_TTL_S) }), put: (key, value, ttlMs) => env.MCP_LISTINGS_KV.put(key, value, { expirationTtl: Math.max(60, Math.ceil(ttlMs / 1000)) }) }) } } : {}),
});

let loaded: number | undefined;
let served = 0;

const handler = {
  async scheduled(_controller, env) {
    await Pool.warm(env.SESSION_POOL);
  },
  async fetch(request, env, ctx) {
    loaded ??= Date.now();
    served++;
    const { pathname, searchParams } = new URL(request.url);
    if ((request.method === "GET" || request.method === "HEAD") && pathname === "/") {
      const page = THEMES.get(searchParams.get("theme") ?? "nanocode");
      return page ? env.ASSETS.fetch(new URL(page, request.url), { method: request.method }) : refuse("theme is claude, codex or nanocode", 404);
    }
    if (request.method === "POST" && (pathname === "/api/device/code" || pathname === "/api/device/token")) return Account.device(request, pathname.slice("/api/device/".length));
    if (request.method === "GET" && pathname.startsWith("/api/github/")) return archive(pathname);
    if (request.method === "GET" && pathname === "/install") return Response.redirect("https://nanocode.xyz/install", 308);
    if ((request.method === "GET" || request.method === "HEAD") && pathname === "/how-it-works") return Response.redirect("https://nanocode.xyz/experiments/durable-nanocode-on-cloudflare", 308);
    if (request.method === "GET" && pathname === "/relay") return Relay.route(request, { namespace: env.HAND_RELAYS });
    const started = performance.now();
    const refused = env.CHAT_PUBLIC === "1" && !(await owner(request, env)) ? await admit(request, env) : undefined;
    const admitted = performance.now();
    const response = refused ?? await wallets.fetch(request, env) ?? await nanocode.fetch(request, env, ctx);
    if (response.webSocket || response.status === 101) return response;
    const timed = new Response(response.body, response);
    timed.headers.append("server-timing", "admit;dur=" + Math.round(admitted - started) + ", worker;dur=" + Math.round(performance.now() - started) + ", isolate;dur=" + (Date.now() - loaded) + ";desc=" + served);
    return timed;
  },
} satisfies ExportedHandler<Env>;
return { handler, nanocode };
}

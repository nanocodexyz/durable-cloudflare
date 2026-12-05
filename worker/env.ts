import type { HandRelay, McpListings, PlanVault, PublicLimit, RelayContainer, SessionPool } from "nanocode-ts/cloudflare/objects";
import type { PythonSci } from "nanocode-ts/bash";
import type { Env as Machines } from "nanocode-ts/machines/cloudflare";

export interface Env extends Machines.Env {
  AI: Ai;
  ASSETS: Fetcher;
  AI_GATEWAY_ID: string;
  OPENAI_SERVICE_TIER: string;
  MODEL_FIRST_BYTE_MS?: string;
  ACCESS_TOKEN_SHA256: string;
  CHAT_PUBLIC: string;
  HAND_RELAYS: DurableObjectNamespace<HandRelay>;
  PUBLIC_LIMITS: DurableObjectNamespace<PublicLimit>;
  PUBLIC_RATE: RateLimit;
  MCP_LISTINGS: DurableObjectNamespace<McpListings>;
  MCP_LISTINGS_KV: KVNamespace;
  MCP_LISTING_CACHE_TTL_S: string;
  PLANS: DurableObjectNamespace<PlanVault>;
  RELAY: DurableObjectNamespace<RelayContainer>;
  SESSION_POOL: DurableObjectNamespace<SessionPool>;
  SESSION_POOL_CACHED_NAMES: string;
  SESSION_POOL_KEEPALIVE_MS: string;
  SESSION_POOL_SIZE: string;
  PLAN_SECRET: string;
  // python3 on nanocode-cloudflare-durable-python (wrangler.python.jsonc), used only when PYTHON_REMOTE is "1".
  PYTHON?: PythonSci.Service;
  PYTHON_REMOTE?: string;
  TEMPO_SPONSOR_KEY?: string;
  TEMPO_SPONSOR_ACCOUNT?: string;
}

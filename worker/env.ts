import type { HandRelay, McpListings, PlanVault, PublicLimit, RelayContainer, SessionPool } from "nanocode-ts/cloudflare/objects";
import type * as Python from "nanocode-ts/cloudflare/python";
import type * as Sandbox from "nanocode-ts/cloudflare/sandbox";
import type { Env as Machines } from "nanocode-ts/machines/cloudflare";

export interface Env extends Machines.Env {
  PYTHON?: Python.Service;
  SANDBOX?: Sandbox.Service;
  AI: Ai;
  ASSETS: Fetcher;
  AI_GATEWAY_ID: string;
  OPENAI_SERVICE_TIER: string;
  MODEL_FIRST_BYTE_MS?: string;
  ACCESS_TOKEN_SHA256: string;
  CHAT_PUBLIC: string;
  HAND_RELAYS: DurableObjectNamespace<HandRelay>;
  PUBLIC_LIMITS?: DurableObjectNamespace<PublicLimit>;
  PUBLIC_RATE: RateLimit;
  MCP_LISTINGS?: DurableObjectNamespace<McpListings>;
  MCP_LISTINGS_KV: KVNamespace;
  MCP_LISTING_CACHE_TTL_S: string;
  PLANS: DurableObjectNamespace<PlanVault>;
  RELAY: DurableObjectNamespace<RelayContainer>;
  SESSION_POOL?: DurableObjectNamespace<SessionPool>;
  SESSION_POOL_CACHED_NAMES: string;
  SESSION_POOL_KEEPALIVE_MS: string;
  SESSION_POOL_SIZE: string;
  PLAN_SECRET?: string;
  TEMPO_SPONSOR_KEY?: string;
  TEMPO_SPONSOR_ACCOUNT?: string;
}

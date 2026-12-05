import { PublicLimit } from "nanocode-ts/cloudflare/limit";
import { SessionPool } from "nanocode-ts/cloudflare/pool";
import type { Env as Machines } from "nanocode-ts/machines/cloudflare";
import * as Wallets from "nanocode-ts/machines/cloudflare/wallets";
import { PlanVault } from "nanocode-ts/plans/cloudflare";
import { sponsor } from "./sponsor";

interface Env extends Machines.Env {
  TEMPO_SPONSOR_KEY?: string;
  TEMPO_SPONSOR_ACCOUNT?: string;
}

const wallets = Wallets.create<Env>({ account: async () => null, kv: true, scripts: true, sponsor });

export const { Wallet } = wallets;
export { PlanVault, PublicLimit, SessionPool };

export default {
  fetch: () => Response.json({ error: "not_found" }, { status: 404 }),
} satisfies ExportedHandler;

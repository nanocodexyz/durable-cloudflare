// Moves a custom domain to another Worker in one Workers Domains API call, keeping its certificate.
// node scripts/move-domain.mjs <hostname> <worker>, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
// Without override_existing_origin the API refuses a domain another Worker holds (409, code 100116).
const [hostname, service] = process.argv.slice(2);
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
if (!hostname || !service || !token || !account) throw new Error("usage: CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/move-domain.mjs <hostname> <worker>");

async function api(method, path, body) {
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account + path, { method, headers: { authorization: "Bearer " + token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await response.json();
  if (!json.success) throw new Error(method + " " + path + " answered " + response.status + ": " + JSON.stringify(json.errors));
  return json.result;
}

const [held] = await api("GET", "/workers/domains?hostname=" + encodeURIComponent(hostname));
if (!held) throw new Error(hostname + " is not a Workers custom domain in this account");
console.log("before", JSON.stringify({ hostname: held.hostname, service: held.service, environment: held.environment, id: held.id }));
if (held.service === service) process.exit(0);
const started = Date.now();
const moved = await api("PUT", "/workers/domains", { hostname, service, environment: held.environment ?? "production", zone_id: held.zone_id, override_existing_origin: true });
console.log("after", JSON.stringify({ hostname: moved.hostname, service: moved.service, environment: moved.environment, id: moved.id, ms: Date.now() - started }));

import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { LOCAL_TOKEN, localOptions } from "./local-runtime.mjs";

// A session's reopen after its isolate went away: TURNS turns (each one tool call and a reply), then a
// fresh workerd on the same storage takes one more turn. Prints that turn's time and the session
// object's SQL rows read for it. GATE_SNAPSHOT_GATES=<n> turns on the snapshot at turn end.
// node scripts/measure-reopen.mjs [turns]

const TURNS = Number(process.argv[2] ?? 40);
const sse = events => new Response(events.map(([event, data]) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } });
let calls = 0;
const reply = (input, content, delta, stop) => sse([
  ["message_start", { type: "message_start", message: { id: "m" + calls, type: "message", role: "assistant", model: input.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 8, output_tokens: 0 } } }],
  ["content_block_start", { type: "content_block_start", index: 0, content_block: content }],
  ["content_block_delta", { type: "content_block_delta", index: 0, delta }],
  ["content_block_stop", { type: "content_block_stop", index: 0 }],
  ["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 4 } }],
  ["message_stop", { type: "message_stop" }],
]);
const provider = async request => {
  calls++;
  const input = await request.json();
  const last = input.messages.at(-1);
  const answered = Array.isArray(last.content) && last.content.some(part => part.type === "tool_result");
  if (!answered) return reply(input, { type: "tool_use", id: "toolu_" + calls, name: "exec", input: {} }, { type: "input_json_delta", partial_json: JSON.stringify({ code: "text('result " + calls + " ' + 'x'.repeat(2000));" }) }, "tool_use");
  return reply(input, { type: "text", text: "" }, { type: "text_delta", text: "reply " + calls + " " + "y".repeat(1000) }, "end_turn");
};

const agent = process.env.GATE_SNAPSHOT_GATES ? { GATE_SNAPSHOT_GATES: process.env.GATE_SNAPSHOT_GATES } : {};
const persistence = resolve(mkdtempSync("output/local-state-"));
const headers = { authorization: "Bearer " + LOCAL_TOKEN, "content-type": "application/json" };
const session = "reopen-" + Date.now();
const base = "http://worker/sessions/" + session + "/turns";
const objectName = JSON.stringify(["owner", session]);
const OBJECTS = process.env.NANOCODE_SPLIT === "1" || process.env.NANOCODE_LITE === "1" ? "objects" : "nanocode";

async function turn(mf, id) {
  const start = performance.now();
  const submitted = await mf.dispatchFetch(base, { method: "POST", headers, body: JSON.stringify({ request_id: id, prompt: "turn " + id }) });
  if (submitted.status !== 202) throw new Error("submit " + submitted.status + " " + await submitted.text());
  for (;;) {
    const report = await (await mf.dispatchFetch(base + "/" + id, { headers })).json();
    if (report.status === "completed") return performance.now() - start;
    if (report.status === "failed" || report.status === "cancelled") throw new Error(JSON.stringify(report));
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
const rowsRead = async mf => (await (await mf.dispatchFetch("http://worker/sessions/" + session + "/metrics", { headers })).json()).sql.rows_read;

let mf = new Miniflare(convertV4MiniflareOptions(localOptions({ provider, agent, persistence })));
await mf.ready;
const metric = async () => (await (await mf.dispatchFetch("http://worker/sessions/" + session + "/metrics", { headers })).json()).sql;
await turn(mf, "t0");
const warmBefore = await metric();
const warmStart = performance.now();
for (let i = 1; i < TURNS; i++) await turn(mf, "t" + i);
const warmMs = (performance.now() - warmStart) / (TURNS - 1);
const warmAfter = await metric();
const warm = { ms_per_turn: Math.round(warmMs * 10) / 10, rows_written_per_turn: Math.round((warmAfter.rows_written - warmBefore.rows_written) / (TURNS - 1) * 100) / 100, rows_read_per_turn: Math.round((warmAfter.rows_read - warmBefore.rows_read) / (TURNS - 1) * 100) / 100 };
const storage = await mf.unsafeGetDurableObjectStorage(OBJECTS, "AgentSession", { name: objectName });
const tables = {};
for (const name of ["mws_gate", "mws_root", "mws_template", "mws_spill"]) tables[name] = await storage.exec("SELECT COUNT(*) AS n FROM " + name).then(rows => rows[0].n, () => null);
await mf.dispose();
const results = [];
for (let round = 0; round < 3; round++) {
  mf = new Miniflare(convertV4MiniflareOptions(localOptions({ provider, agent, persistence })));
  await mf.ready;
  const before = await rowsRead(mf);
  const ms = await turn(mf, "cold" + round);
  const after = await rowsRead(mf);
  results.push({ ms: Math.round(ms), rows_read: after - before });
  await mf.dispose();
}
console.log(JSON.stringify({ turns: TURNS, snapshot_gates: process.env.GATE_SNAPSHOT_GATES ?? null, tables, warm, reopen: results }));

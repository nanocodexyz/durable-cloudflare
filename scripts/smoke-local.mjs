import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { performance } from "node:perf_hooks";
import { LOCAL_TOKEN, localOptions, served, stats } from "./local-runtime.mjs";

// One local run of every script: the health route, a wallet route (secrets in the Wallet object) and a
// turn whose tool call runs python3 with a subprocess and os.system on the session's workspace.
// node scripts/smoke-local.mjs (output/deploy), or NANOCODE_SPLIT=1 for the split deployment.

const PYTHON = [
  "import os, subprocess",
  "open('from-python.txt', 'w').write('written by python')",
  "child = subprocess.run(['cat', 'from-python.txt'], capture_output=True, text=True)",
  "status = os.system('echo written by the shell > from-shell.txt')",
  "big = 'X' * 40000",
  "open('big-cas.txt', 'w').write(big)",
  "assert len(open('big-cas.txt').read()) == 40000",
  "print('child=' + child.stdout + ' status=' + str(status) + ' shell=' + open('from-shell.txt').read().strip() + ' big=' + str(len(open('big-cas.txt').read())))",
].join("\n");
const CODE = "await tools.Write({ file_path: 'smoke.py', content: " + JSON.stringify(PYTHON) + " }); const ran = await tools.Bash({ command: 'python3 smoke.py && cat from-shell.txt' }); text((ran.stdout || '') + (ran.stderr ? ' STDERR: ' + ran.stderr : '') + (!ran.stdout && !ran.stderr ? JSON.stringify(ran) : ''));";

let modelCalls = 0;
let rejected = 0;
const results = [];
const sse = events => new Response(events.map(([event, data]) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } });
const start = input => ["message_start", { type: "message_start", message: { id: "message-" + modelCalls, type: "message", role: "assistant", model: input.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 8, output_tokens: 0 } } }];
const block = (index, content, delta, stop) => [
  ["content_block_start", { type: "content_block_start", index, content_block: content }],
  ["content_block_delta", { type: "content_block_delta", index, delta }],
  ["content_block_stop", { type: "content_block_stop", index }],
  ["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 4 } }],
  ["message_stop", { type: "message_stop" }],
];

function model(input) {
  const last = input.messages.at(-1);
  const result = Array.isArray(last.content) ? last.content.find(part => part.type === "tool_result") : undefined;
  if (!result) return sse([start(input), ...block(0, { type: "tool_use", id: "toolu_smoke_" + modelCalls, name: "exec", input: {} }, { type: "input_json_delta", partial_json: JSON.stringify({ code: CODE }) }, "tool_use")]);
  results.push(typeof result.content === "string" ? result.content : result.content.map(part => part.text ?? "").join(""));
  return sse([start(input), ...block(0, { type: "text", text: "" }, { type: "text_delta", text: "smoke-done" }, "end_turn")]);
}

const provider = async request => {
  if (new URL(request.url).hostname !== "provider.invalid") throw new Error("unexpected outbound " + request.url);
  modelCalls++;
  const input = await request.json();
  if (JSON.stringify(input.messages).includes("REJECT_400")) {
    rejected++;
    return Response.json({ type: "error", error: { type: "invalid_request_error", message: "prompt is too long" } }, { status: 400 });
  }
  return model(input);
};

const mode = process.env.NANOCODE_SPLIT === "1" ? "split" : "single";
const begin = performance.now();
const mf = new Miniflare(convertV4MiniflareOptions(localOptions({ provider })));
const headers = { authorization: "Bearer " + LOCAL_TOKEN, "content-type": "application/json" };
const checks = [];
const check = (name, passed, detail) => { checks.push(passed); console.log((passed ? "PASS " : "FAIL ") + name + (passed ? "" : ": " + JSON.stringify(detail).slice(0, 1500))); };
try {
  await mf.ready;
  console.log("mode " + mode + ", ready in " + Math.round(performance.now() - begin) + " ms");
  const health = await mf.dispatchFetch("http://worker/health", { headers });
  check("health", health.ok, health.status);
  const me = await mf.dispatchFetch("http://worker/v1/me", { headers });
  const meBody = await me.text();
  check("wallet route reads the owner's wallet", me.ok && meBody.includes("secrets"), { status: me.status, body: meBody });
  const session = "smoke-" + Date.now();
  const turnStart = performance.now();
  const submitted = await mf.dispatchFetch("http://worker/sessions/" + session + "/turns", { method: "POST", headers, body: JSON.stringify({ request_id: "smoke", prompt: "run the smoke script" }) });
  check("turn accepted with 202", submitted.status === 202, { status: submitted.status, body: await submitted.text() });
  let turn;
  for (let i = 0; i < 600; i++) {
    turn = await (await mf.dispatchFetch("http://worker/sessions/" + session + "/turns/smoke", { headers })).json();
    if (["completed", "failed", "cancelled"].includes(turn.status)) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  console.log("turn " + turn.status + " in " + Math.round(performance.now() - turnStart) + " ms");
  check("turn completed", turn.status === "completed", turn);
  const output = results[0] ?? "";
  check("python3 ran its subprocess and os.system on the workspace", output.includes("child=written by python status=0 shell=written by the shell big=40000") && output.trim().endsWith("written by the shell"), output);
  const rejectedBase = "http://worker/sessions/" + session + "-rejected/turns";
  const refused = await mf.dispatchFetch(rejectedBase, { method: "POST", headers, body: JSON.stringify({ request_id: "rejected", prompt: "REJECT_400" }) });
  check("rejected turn accepted with 202", refused.status === 202, { status: refused.status, body: await refused.text() });
  let failed;
  for (let i = 0; i < 200; i++) {
    failed = await (await mf.dispatchFetch(rejectedBase + "/rejected", { headers })).json();
    if (failed.status !== "queued" && failed.status !== "running") break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  await new Promise(resolve => setTimeout(resolve, 1500));
  const again = await mf.dispatchFetch(rejectedBase, { method: "POST", headers, body: JSON.stringify({ request_id: "rejected", prompt: "REJECT_400" }) });
  await again.text();
  check("a turn the provider rejects with 400 fails after one model call", failed.status === "failed" && again.status === 200 && rejected === 1, { failed, again: again.status, rejected });
  const events = await mf.dispatchFetch("http://worker/sessions/" + session + "/events", { headers });
  const eventsJson = await events.json();
  check("GET /events returns turn history via readModule", events.ok && Array.isArray(eventsJson.events) && eventsJson.events.length > 0, { status: events.status, count: eventsJson.events?.length });
  check("python3 ran with python.data", ((served["public/nanocode-ts/python.data"] ?? 0) + (served["public-python/nanocode-ts/python.data"] ?? 0)) > 0, { served, stats });
  console.log("python.data range stats:", stats);
} finally {
  await mf.dispose();
}
if (checks.includes(false)) process.exit(1);

import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { LOCAL_TOKEN, localOptions } from "./local-runtime.mjs";

// python3 latency through the Bash tool, as one session's turns see it: the first python3 and then
// warm ones, each alone (python3 -c) and with one subprocess the script starts in the session's shell.
// node scripts/measure-python.mjs [turns]; NANOCODE_LITE=1 or NANOCODE_PYTHON=1 for the Python Worker.

const TURNS = Number(process.argv[2] ?? 6);
// Each turn times these Bash calls in order (PYTHON_ORDER=child runs the subprocess call first).
const CALLS = {
  plain: { command: "python3 -c 'print(6 * 7)'", out: "42" },
  child: { command: "python3 -c 'import subprocess; print(subprocess.run([\"echo\", \"hi\"], capture_output=True, text=True).stdout.strip())'", out: "hi" },
  system: { command: "python3 -c 'import os; os.system(\"echo sys\")'", out: "sys" },
};
const ORDER = (process.env.PYTHON_ORDER ?? "plain,child,system").split(",");
const CODE = [
  "const timed = async command => { const start = Date.now(); const ran = await tools.Bash({ command }); return { ms: Date.now() - start, out: ran.stdout.trim(), err: ran.stderr.trim() }; };",
  "const ran = {};",
  ...ORDER.map(name => "ran." + name + " = await timed(" + JSON.stringify(CALLS[name].command) + ");"),
  "text(JSON.stringify(ran));",
].join("\n");

let calls = 0;
const results = [];
const sse = events => new Response(events.map(([event, data]) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n").join(""), { headers: { "content-type": "text/event-stream" } });
const reply = (input, content, delta, stop) => sse([
  ["message_start", { type: "message_start", message: { id: "m" + calls, type: "message", role: "assistant", model: input.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 8, output_tokens: 0 } } }],
  ["content_block_start", { type: "content_block_start", index: 0, content_block: content }],
  ["content_block_delta", { type: "content_block_delta", index: 0, delta }],
  ["content_block_stop", { type: "content_block_stop", index: 0 }],
  ["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 4 } }],
  ["message_stop", { type: "message_stop" }],
]);
const provider = async request => {
  if (new URL(request.url).hostname !== "provider.invalid") throw new Error("unexpected outbound " + request.url);
  calls++;
  const input = await request.json();
  const last = input.messages.at(-1);
  const result = Array.isArray(last.content) ? last.content.find(part => part.type === "tool_result") : undefined;
  if (!result) return reply(input, { type: "tool_use", id: "toolu_" + calls, name: "exec", input: {} }, { type: "input_json_delta", partial_json: JSON.stringify({ code: CODE }) }, "tool_use");
  const body = typeof result.content === "string" ? result.content : result.content.map(part => part.text ?? "").join("");
  results.push(JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)));
  return reply(input, { type: "text", text: "" }, { type: "text_delta", text: "done" }, "end_turn");
};

const headers = { authorization: "Bearer " + LOCAL_TOKEN, "content-type": "application/json" };
const mf = new Miniflare(convertV4MiniflareOptions(localOptions({ provider })));
try {
  await mf.ready;
  const session = "python-" + Date.now();
  for (let i = 0; i < TURNS; i++) {
    const id = "t" + i;
    await mf.dispatchFetch("http://worker/sessions/" + session + "/turns", { method: "POST", headers, body: JSON.stringify({ request_id: id, prompt: "measure" }) });
    for (;;) {
      const turn = await (await mf.dispatchFetch("http://worker/sessions/" + session + "/turns/" + id, { headers })).json();
      if (["completed", "failed", "cancelled"].includes(turn.status)) { if (turn.status !== "completed") throw new Error(JSON.stringify(turn)); break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
} finally {
  await mf.dispose();
}
for (const result of results) for (const name of ORDER) if (result[name].out !== CALLS[name].out) throw new Error("python3 answered " + JSON.stringify(result));
console.log(JSON.stringify({ mode: process.env.NANOCODE_LITE === "1" ? "lite" : process.env.NANOCODE_PYTHON === "1" ? "python-worker" : process.env.NANOCODE_SPLIT === "1" ? "split" : "single", ...Object.fromEntries(ORDER.map(name => [name + "_ms", results.map(result => result[name].ms)])) }));

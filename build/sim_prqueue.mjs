// A PR SET WITH NO SIGNAL MUST BE QUEUED, NOT THROWN AWAY.
//
// Every personal_records write is an UPSERT (`?on_conflict=user_id,exercise_name`), but queueWrite
// only queued a POST that opted in with `idempotent:true`, and none of the PR call sites did — so
// offline each PR write degraded to a one-shot request and was lost. This drives the real
// `sb.queueWrite` with a fetch that fails at the transport layer (what no signal looks like) and
// asserts the write lands in the durable queue, an identical replay does not pile up, a different
// PR does, and the queue replays it once the network is back.
import { JSDOM } from "jsdom";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const BUILD = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
global.localStorage = dom.window.localStorage;
try { Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true }); } catch {}

let online = false;
const sent = [];
global.fetch = window.fetch = async (url, opts = {}) => {
  if (!online) throw new TypeError("Failed to fetch");
  sent.push({ url: String(url), method: opts.method, body: opts.body });
  return new Response("[]", { status: 201, headers: { "Content-Type": "application/json" } });
};

const { sb } = await import(join(BUILD, "app.mjs"));
const Q = () => JSON.parse(localStorage.getItem("seshd_write_queue") || "[]");
const PR = (w) => ["personal_records?on_conflict=user_id,exercise_name",
  { method: "POST", idempotent: true, headers_extra: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ user_id: "u1", exercise_name: "Bench Press", weight_lbs: w }) }];

localStorage.removeItem("seshd_write_queue");
await sb.queueWrite(...PR(225), "tok");
check("an offline PR upsert is queued", Q().length === 1, JSON.stringify(Q()));
await sb.queueWrite(...PR(225), "tok");
check("the same PR re-sent offline does not pile up", Q().length === 1, `queue=${Q().length}`);
await sb.queueWrite(...PR(230), "tok");
check("a NEW best for the same lift is queued too (different body)", Q().length === 2, `queue=${Q().length}`);

// Control: a bare POST without the opt-in must still be refused by the queue (it could double-insert).
let threw = false;
try { await sb.queueWrite("posts", { method: "POST", body: "{}" }, "tok"); } catch { threw = true; }
check("[control] a plain POST is still not queued", threw && Q().length === 2);

online = true;
const r = await sb.flushWriteQueue("tok");
check("reconnect replays both queued PR writes", r.flushed === 2 && Q().length === 0, JSON.stringify(r));
check("they replay in order (230 last, so it wins)",
  sent.length === 2 && /"weight_lbs":230/.test(sent[1].body), JSON.stringify(sent.map(s => s.body)));

// ── ORDER: a repeat must move to the END, or a write queued in between replays last. ──
// Audit, Dec 10: POST 200, DELETE, POST 200 offline replayed "200 then DELETE" and the server
// ended with no PR (the undo-finish-then-finish-again shape); 200, 180, 200 ended at 180.
async function replay(steps) {
  localStorage.removeItem("seshd_write_queue"); online = false; sent.length = 0;
  for (const st of steps) {
    if (st === "DEL") await sb.queueWrite("personal_records?user_id=eq.u1&exercise_name=eq.Bench%20Press", { method: "DELETE" }, "tok");
    else await sb.queueWrite(...PR(st), "tok");
  }
  online = true; await sb.flushWriteQueue("tok");
  const last = sent[sent.length - 1];
  return last ? (last.method === "DELETE" ? "DEL" : JSON.parse(last.body).weight_lbs) : null;
}
check("POST 200, DELETE, POST 200 offline ends on the 200, not the delete", (await replay([200, "DEL", 200])) === 200);
check("200, 180, 200 offline ends on 200", (await replay([200, 180, 200])) === 200);
{
  // A write queued WHILE a flush is awaiting must survive it (audit, Dec 13).
  localStorage.removeItem("seshd_write_queue"); online = false; sent.length = 0;
  await sb.queueWrite(...PR(200), "tok");
  online = true;
  let injected = false;
  const realFetch = global.fetch;
  global.fetch = window.fetch = async (url, opts = {}) => {
    if (!injected) { injected = true; online = false; await sb.queueWrite(...PR(215), "tok"); online = true; }
    return realFetch(url, opts);
  };
  await sb.flushWriteQueue("tok");
  global.fetch = window.fetch = realFetch;
  check("a PR queued during a flush is still queued afterwards", Q().some(i => /"weight_lbs":215/.test(i.body || "")), JSON.stringify(Q()));
}
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);

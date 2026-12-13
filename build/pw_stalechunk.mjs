// A page loaded before a deploy names chunk files the new deploy no longer serves. The first
// lazy screen then fails to import. The app must reload ONCE (which fetches the new index and
// works) and must never reload-loop when a chunk is genuinely gone. Serves dist from its own
// server so the chunk response can change between requests — Playwright routes do not
// intercept dynamic imports reliably (documented in CLAUDE.md).
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { chromium } from "playwright-core";
const DIST = path.resolve("../dist"); const PORT = 8297;
const chunk = fs.readdirSync(path.join(DIST, "assets")).find(f => /^AuthScreen-.*\.js$/.test(f));
if (!chunk) { console.log("FAIL no AuthScreen chunk in dist"); process.exit(1); }
let mode = "once", hits = 0;
const types = { ".js":"text/javascript", ".css":"text/css", ".html":"text/html", ".png":"image/png", ".svg":"image/svg+xml", ".json":"application/json", ".woff2":"font/woff2" };
const srv = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split("?")[0]); if (u === "/") u = "/index.html";
  if (u.endsWith(chunk)) { hits++; if (mode === "always" || hits === 1) { res.writeHead(404); return res.end(); } }
  const f = path.join(DIST, u);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" }); fs.createReadStream(f).pipe(res);
}).listen(PORT);
let fail = 0; const check = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"} ${n}${d ? " — " + d : ""}`); if (!c) fail++; };
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
for (const m of ["once", "always"]) {
  mode = m; hits = 0;
  const ctx = await b.newContext({ viewport: { width: 402, height: 874 } });
  const p = await ctx.newPage();
  await p.route("**/*supabase.co/**", r => r.abort());
  let navs = 0; p.on("framenavigated", f => { if (f === p.mainFrame()) navs++; });
  await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(5000);
  const text = await p.evaluate(() => document.body.innerText);
  if (m === "once") {
    check("[control] the chunk really failed first", hits >= 2, `hits=${hits}`);
    check("stale chunk → one reload, then the screen works", /Start Tracking/.test(text), `navs=${navs}`);
    check("no error screen shown", !/Something went sideways/.test(text));
    check("exactly one reload", navs === 2, `navs=${navs}`);
  } else {
    check("missing chunk → error screen after one try", /Something went sideways/.test(text), text.slice(0, 80));
    check("no reload loop", navs === 2, `navs=${navs}`);
  }
  await ctx.close();
}
await b.close(); srv.close();
console.log(fail ? `${fail} FAIL(S)` : "ALL PASS"); process.exit(fail ? 1 : 0);

// REDUCE MOTION MUST FREEZE THE SEASONAL ORNAMENTS, NOT DELETE THEM.
//
// The old rule was `.seshd-decor * { animation: none }`. Every traveller (ghosts, snow, petals,
// leaves, balls) then fell back to its un-animated resting style — an inline opacity 0 at the top
// edge — so a Reduce Motion user got no seasonal ornaments at all, while the behind-the-nav layer
// (Spring's grass) kept swaying because it lives outside .seshd-decor. Now they are paused at the
// frame their negative delay put them on. For each decorated theme, with reducedMotion "reduce":
// no decor animation is RUNNING, and several ornaments are still VISIBLE on screen. A control run
// without reduced motion proves the ornaments do animate normally (or the check means nothing).
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const meta = src.slice(src.indexOf("const THEME_META = ["), src.indexOf("\n];", src.indexOf("const THEME_META = [")));
const themes = [...meta.matchAll(/id:\s*"(\w+)"[^\n]*decor:\s*"\w+"/g)].map(m => m[1]);

const ME = "11111111-1111-4111-8111-111111111111";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
check("found the decorated themes", themes.length >= 6, JSON.stringify(themes));

async function boot(theme, reducedMotion) {
  const ctx = await b.newContext({ viewport: { width: 428, height: 926 }, reducedMotion });
  const page = await ctx.newPage();
  await page.addInitScript(([me, th]) => {
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: th, unit: "lbs", programs: [], history: {},
      workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "tok", refresh_token: "ref", user: { id: me, email: "m@e.com" } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  }, [ME, theme]);
  await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ access_token: "tok", refresh_token: "ref", user: { id: ME, email: "m@e.com" } }) }));
  await page.route("**/rest/v1/**", r => /profiles\?/.test(r.request().url())
    ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: ME, username: "momo", name: "Mo", unit: "lbs", theme }]) })
    : r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.goto(`http://127.0.0.1:${process.env.PORT || 8199}/`, { waitUntil: "load", timeout: 20000 });
  await page.waitForTimeout(2600);
  return { ctx, page };
}

const probe = page => page.evaluate(() => {
  const roots = [...document.querySelectorAll(".seshd-decor, .seshd-decor-back")];
  const inDecor = el => roots.some(r => r.contains(el));
  const anims = document.getAnimations().filter(a => a.effect?.target && inDecor(a.effect.target));
  // An ornament is VISIBLE if its effective opacity (all ancestors up to the root) is real and
  // its box is on screen. Only animated elements count — the fixed webs/icicles render either way.
  const vis = new Set();
  for (const a of anims) {
    const el = a.effect.target; let op = 1, n = el;
    while (n && n !== document.body) { op *= parseFloat(getComputedStyle(n).opacity || "1"); n = n.parentElement; }
    const r = el.getBoundingClientRect();
    if (op > 0.05 && r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) vis.add(el);
  }
  return { roots: roots.length, total: anims.length, running: anims.filter(a => a.playState === "running").length, visible: vis.size };
});

for (const th of themes) {
  const { ctx, page } = await boot(th, "reduce");
  const r = await probe(page);
  check(`${th}: the decor layer rendered`, r.roots > 0, JSON.stringify(r));
  check(`${th}: nothing in the decor is moving under Reduce Motion`, r.total > 0 && r.running === 0, JSON.stringify(r));
  check(`${th}: ornaments are still on screen, frozen`, r.visible >= 3, JSON.stringify(r));
  // Quadball's balls are placed on the on-screen, fully opaque stretch of their keyframes under
  // Reduce Motion, so ALL of them must be visible, not just most (a floor of 3 only caught the
  // original bug by luck).
  if (th === "quadball") check(`quadball: every ball is on screen, frozen`, r.visible >= r.total && r.total >= 5, JSON.stringify(r));
  await ctx.close();
}
{
  const { ctx, page } = await boot(themes[0], "no-preference");
  const r = await probe(page);
  check(`[control] ${themes[0]} animates normally without Reduce Motion`, r.running > 0, JSON.stringify(r));
  await ctx.close();
}
await b.close();
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);

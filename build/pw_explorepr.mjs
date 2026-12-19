// THE EXPLORE PR BADGE MUST READ ON EVERY THEME (Mo, Dec 19, Summer). It was gold text on a
// see-through black chip, which on a light card composites to grey and hid the gold at ~1:1.
// Renders a PR tile on EVERY registered theme and measures the painted badge: its text against
// its own fill (>= 4.5:1), and the fill against the card it sits on (>= 3:1, a graphical object).
import { chromium } from "playwright-core";
import fs from "node:fs";
const PORT = process.env.PORT || "8199";
const src = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const meta = src.slice(src.indexOf("const THEME_META = ["), src.indexOf("\n];", src.indexOf("const THEME_META = [")));
const themes = [...meta.matchAll(/\{\s*id:\s*"(\w+)"/g)].map(m => m[1]);
const ME = "11111111-1111-4111-8111-111111111111", STR = "33333333-3333-4333-8333-333333333333";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
check("[control] found the registered themes", themes.length >= 9, JSON.stringify(themes));
const ROW = { id: "a2000000-0000-4000-8000-000000000000", user_id: STR, type: "workout", caption: "", image_url: null, unit: "lbs", is_pr: true,
  client_id: null, created_at: new Date(Date.now() - 36e5).toISOString(), kudos: [], comments: [],
  workout: { name: "Heavy Legs", duration: 1500, volume: 15000, exercises: [{ name: "Back Squat", isPR: true, sets: [{ w: 315, r: 3 }] }] } };
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
for (const theme of themes) {
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  page.setDefaultTimeout(5000);
  await page.addInitScript(([me, theme]) => {
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme, unit: "lbs", isPublic: true, programs: [], history: {},
      workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo", name: "Mo" }, users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "tok", user: { id: me } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  }, [ME, theme]);
  await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "tok", user: { id: ME } }) }));
  await page.route("**/storage/v1/**", r => r.abort());
  await page.route("**/rest/v1/**", r => {
    const u = r.request().url();
    const json = b => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (r.request().method() !== "GET") return json([]);
    if (/\/posts\?select=id,user_id,type/.test(u)) return json([ROW]);
    if (/public_profiles\?/.test(u)) return json([{ id: ME, username: "momo", name: "Mo", is_public: true }, { id: STR, username: "liftlady", name: "Lift Lady", is_public: true }]);
    if (/profiles\?/.test(u)) return json([{ id: ME, username: "momo", name: "Mo", unit: "lbs", is_public: true, seen_onboarding: true, theme }]);
    return json([]);
  });
  await page.goto(`http://127.0.0.1:${PORT}/?t=${theme}`, { waitUntil: "load" });
  await page.waitForTimeout(2400);
  await page.locator('button[aria-label="Discover"]').first().click();
  await page.waitForTimeout(1500);
  const m = await page.evaluate(() => {
    const rgba = s => { const v = (s.match(/[\d.]+/g) || []).map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
    const lum = c => [c.r, c.g, c.b].map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
    const b = document.querySelector("[data-explore-pr]");
    if (!b) return null;
    // The card: nearest ancestor with an opaque background.
    let card = b.parentElement, cbg = null;
    while (card) { const c = rgba(getComputedStyle(card).backgroundColor); if (c.a > 0.95) { cbg = c; break; } card = card.parentElement; }
    const fill = rgba(getComputedStyle(b).backgroundColor), ink = rgba(getComputedStyle(b).color);
    return { text: ratio(ink, fill), edge: cbg ? ratio(fill, cbg) : null, fillAlpha: fill.a };
  });
  check(`${theme}: the PR badge rendered`, !!m, JSON.stringify(m));
  if (m) {
    check(`${theme}: the badge's fill is solid`, m.fillAlpha > 0.95, JSON.stringify(m));
    check(`${theme}: PR text clears 4.5:1 on its fill`, m.text >= 4.5, JSON.stringify(m));
    check(`${theme}: the badge stands off its card (>=3:1)`, m.edge != null && m.edge >= 3, JSON.stringify(m));
  }
  await page.close();
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

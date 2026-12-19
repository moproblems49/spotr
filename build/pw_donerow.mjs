// DONE-ROW INKS, MEASURED ON THE RENDERED ROW (audit, Dec 19). sim_donetint checks doneTint()'s
// own outputs; this checks that SetRow actually PAINTS with them. It reads the real computed colours
// of a finished row and its chips on several themes and asserts:
//  - a done row stands off an undone row (a revert to the old 5.5% green wash fails here),
//  - the "Wt PR" chip and every W/D/F set-type chip clear 4.5:1 on their own composited fill.
import { chromium } from "playwright-core";
const PORT = process.env.PORT || "8199";
const ME = "11111111-1111-4111-8111-111111111111";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
let _n = 0; const uid = () => `u${++_n}`;
const set = (type, done, prTypes) => ({ id: uid(), weight: "135", reps: "8", done, type, ...(prTypes ? { prTypes } : {}) });
const SESSION = { dayName: "Push A", unit: "lbs", exercises: [{ id: uid(), name: "Barbell Bench Press", reps: "5-8",
  sets: [set("warmup", true), set("normal", true, ["weight"]), set("drop", true), set("failure", true), set("normal", false)] }] };
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
for (const theme of ["light", "spring", "arctic", "dark", "winter", "quadball"]) {
  const page = await browser.newPage({ viewport: { width: 428, height: 926 } });
  page.setDefaultTimeout(4000);
  await page.addInitScript(([me, s, theme]) => {
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme, unit: "lbs", programs: [], history: {},
      workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo", name: "Mo" }, users: [] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
    localStorage.setItem("seshd_active_session", JSON.stringify(s));
    localStorage.setItem("seshd_wstart", String(Date.now() - 6e5));
  }, [ME, SESSION, theme]);
  await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
  await page.route("**/rest/v1/**", r => r.abort());
  await page.goto(`http://127.0.0.1:${PORT}/?t=${theme}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  const m = await page.evaluate(() => {
    const rgba = s => { const v = s.match(/[\d.]+/g).map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
    const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    const lum = c => [c.r, c.g, c.b].map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const done = [...document.querySelectorAll('[data-set-row="done"]')], open = document.querySelector('[data-set-row="open"]');
    if (!done.length || !open) return { rendered: false, done: done.length, open: !!open };
    const rowBg = el => rgba(getComputedStyle(el).backgroundColor);
    const chipRatio = (chip, row) => { const ink = rgba(getComputedStyle(chip).color); const fill = over(rgba(getComputedStyle(chip).backgroundColor), rowBg(row)); return +ratio(ink, fill).toFixed(2); };
    const chips = done.map(row => { const c = row.querySelector("[data-set-type-chip]"); return c ? [c.textContent.trim(), chipRatio(c, row)] : null; }).filter(Boolean);
    const prRow = done.find(r => r.querySelector("[data-done-pr-chip]"));
    return { rendered: true, done: done.length, standOff: +ratio(rowBg(done[0]), rowBg(open)).toFixed(2), chips,
      pr: prRow ? chipRatio(prRow.querySelector("[data-done-pr-chip]"), prRow) : null };
  });
  check(`${theme}: [control] done and open set rows rendered`, m.rendered && m.done === 4, JSON.stringify(m));
  if (m.rendered) {
    check(`${theme}: a done row stands off an open row (>=1.25:1)`, m.standOff >= 1.25, `${m.standOff}:1`);
    check(`${theme}: the PR chip renders on the done row`, m.pr != null, JSON.stringify(m));
    check(`${theme}: the PR chip clears 4.5:1 on its own fill`, m.pr >= 4.5, `${m.pr}:1`);
    check(`${theme}: every set-type chip was found`, m.chips.length === 4, JSON.stringify(m.chips));
    for (const [label, r] of m.chips) check(`${theme}: set-type chip ${label} clears 4.5:1 on its own fill`, r >= 4.5, `${r}:1`);
  }
  await page.close();
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

// STUCK SWIPE HINTS (Mo, Dec 16): "some sets get stuck on this green or red".
// The hint opacity is written straight to the DOM mid-drag. A drag that changes direction, or a
// touch the OS cancels (app switch, system gesture), left a hint painted behind the row forever.
// This drives both with real TouchEvents and reads the hints' computed opacity at rest.
import { chromium } from "playwright-core";
const PORT = process.env.PORT || "8199";
const ME = "11111111-1111-4111-8111-111111111111";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
let _n = 0; const uid = () => `u${++_n}`;
const S = n => Array.from({ length: n }, () => ({ id: uid(), weight: "135", reps: "8", done: false, type: "normal" }));
const SESSION = { dayName: "Pull B", unit: "lbs", exercises: [{ id: uid(), name: "Barbell Bench Press", reps: "5-8", sets: S(4) }] };
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 428, height: 926 }, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
await page.addInitScript(([me, s]) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
    workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo", name: "Mo" }, users: [] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_active_session", JSON.stringify(s));
  localStorage.setItem("seshd_wstart", String(Date.now() - 6e5));
}, [ME, SESSION]);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
await page.route("**/rest/v1/**", r => r.abort());
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2000);

// path: list of x-offsets from the start point; end: "touchend" | "touchcancel"
async function drag(nth, path, end) {
  await page.evaluate(nth => {
    const w = document.querySelectorAll("[data-no-tab-swipe]")[nth];
    const el = w?.lastElementChild; window.__el = el; window.__w = w;
    if (!el) return;
    const r = el.getBoundingClientRect();
    window.__y = r.top + r.height / 2; window.__x = r.left + r.width / 2;
    window.__T = (t, cx) => { const tt = new Touch({ identifier: 1, target: el, clientX: cx, clientY: window.__y });
      const live = t === "touchend" || t === "touchcancel" ? [] : [tt];
      return new TouchEvent(t, { bubbles: true, cancelable: true, touches: live, targetTouches: live, changedTouches: [tt] }); };
  }, nth);
  await page.evaluate(() => window.__el.dispatchEvent(window.__T("touchstart", window.__x)));
  for (const d of path) { await page.evaluate(d => window.__el.dispatchEvent(window.__T("touchmove", window.__x + d)), d); await page.waitForTimeout(18); }
  const mid = await hints();
  await page.evaluate(([e, d]) => window.__el.dispatchEvent(window.__T(e, window.__x + d)), [end, path[path.length - 1]]);
  await page.waitForTimeout(500);
  return { mid, rest: await hints() };
}
const hints = () => page.evaluate(() => {
  const kids = [...window.__w.children];
  const op = rgb => { const h = kids.find(c => getComputedStyle(c).backgroundColor.startsWith(rgb)); return h ? parseFloat(getComputedStyle(h).opacity) : null; };
  return { red: op("rgba(239, 68, 68"), green: kids.length ? parseFloat(getComputedStyle(kids[0]).opacity) : null,
           tf: getComputedStyle(window.__el).transform };
});
const rows = await page.evaluate(() => document.querySelectorAll("[data-no-tab-swipe]").length);
check("[control] the fixture rendered deletable set rows", rows >= 4, String(rows));

// 1. Start right (green), swing left (red), let go short of both commits.
const a = await drag(0, [10, 20, 30, 15, 0, -20, -40, -60, -80], "touchend");
check("[control] the red hint lit up mid-drag", a.mid.red > 0.1, JSON.stringify(a.mid));
check("red hint goes away after a right-then-left drag", a.rest.red === 0, JSON.stringify(a.rest));
// 2. Start left, swing right, let go short of completing.
const b = await drag(1, [-10, -20, -30, -10, 10, 30, 45, 55], "touchend");
check("[control] the green hint lit up mid-drag", b.mid.green > 0.3, JSON.stringify(b.mid));
check("green hint goes away after a left-then-right drag", b.rest.green === 0, JSON.stringify(b.rest));
// 3. The OS cancels the touch mid-drag (app switch / system gesture).
const c = await drag(2, [10, 25, 40, 55], "touchcancel");
check("[control] the green hint lit up before the cancel", c.mid.green > 0.3, JSON.stringify(c.mid));
check("a cancelled touch clears the green hint", c.rest.green === 0, JSON.stringify(c.rest));
check("a cancelled touch puts the row back", c.rest.tf === "none" || /matrix\(1, 0, 0, 1, 0, 0\)/.test(c.rest.tf), c.rest.tf);
const done = await page.evaluate(() => JSON.parse(localStorage.getItem("seshd_active_session") || "{}").exercises?.[0]?.sets?.[2]?.done);
check("a cancelled touch does not tick the set", !done, String(done));
const rowsAfter = await page.evaluate(() => document.querySelectorAll("[data-no-tab-swipe]").length);
check("no row was deleted by any of these drags", rowsAfter === rows, `${rows} -> ${rowsAfter}`);
await browser.close();
console.log(fails ? `${fails} FAIL(S)` : "ALL PASS");
process.exit(fails ? 1 : 0);

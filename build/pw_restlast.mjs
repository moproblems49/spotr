// EVERY SET OPENS THE REST TIMER MINIMIZED (Mo, Dec 9; Dec 6 for the last set only). The
// full-screen timer cost a Minimize tap on nearly every set and covered Finish on the last one.
// The bar still counts down; tapping it opens the big timer. Every tick after the first is taken with the
// FULL timer showing first, so a minimized result can only come from the new tick and not from a
// bar left over from the previous set.
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111";
const S = (done) => ({ id: "s" + Math.random(), weight: "135", reps: "8", done, type: "normal" });
const SESSION = { dayName: "Push", unit: "lbs", startedAt: Date.now() - 6e5, exercises: [
  { id: "e1", name: "Barbell Bench Press", reps: "5-8", sets: [S(true), S(false), S(false)] },
  { id: "e2", name: "Dumbbell Fly", reps: "10-12", sets: [S(false)] }] };
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 402, height: 874 } });
page.setDefaultTimeout(5000);
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.addInitScript(([me, sess]) => {
  if (sessionStorage.getItem("s")) return; sessionStorage.setItem("s", "1");
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_active_session", JSON.stringify(sess)); localStorage.setItem("seshd_wstart", String(Date.now() - 6e5));
}, [ME, SESSION]);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
await page.route("**/rest/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
  body: /profiles\?/.test(r.request().url()) ? JSON.stringify([{ id: ME, username: "momo", theme: "dark", seen_onboarding: true }]) : "[]" }));
await page.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2600);
const unticked = () => page.locator('[role="checkbox"][aria-checked="false"]');
const fullTimer = () => page.getByRole("button", { name: "Minimize" }).count();
const miniBar = () => page.getByLabel("Expand rest timer").count();
const expand = async () => { await page.evaluate(() => document.querySelector('[aria-label="Expand rest timer"]')?.click()); await page.waitForTimeout(400); };
const tickNext = async () => { await page.evaluate(() => document.querySelector('[role="checkbox"][aria-checked="false"]')?.click()); await page.waitForTimeout(600); };
check("[control] three sets left to tick", (await unticked().count()) === 3, String(await unticked().count()));
await tickNext();
check("a set in the middle of an exercise opens the timer minimized", (await fullTimer()) === 0 && (await miniBar()) === 1, `full=${await fullTimer()} mini=${await miniBar()}`);
await expand();
check("tapping the bar opens the full timer", (await fullTimer()) === 1, `full=${await fullTimer()}`);
await tickNext();
check("the last set of an exercise opens it minimized", (await fullTimer()) === 0 && (await miniBar()) === 1, `full=${await fullTimer()} mini=${await miniBar()}`);
await expand();
check("[control] expanding brings the full timer back", (await fullTimer()) === 1, `full=${await fullTimer()}`);
await tickNext();
check("[control] every set is now ticked", (await unticked().count()) === 0, String(await unticked().count()));
check("the workout's last set opens it minimized", (await fullTimer()) === 0 && (await miniBar()) === 1, `full=${await fullTimer()} mini=${await miniBar()}`);
const fin = await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find(x => /^finish$/i.test((x.textContent || "").trim()));
  if (!btn) return "no finish";
  const r = btn.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return btn.contains(hit) ? "ok" : "covered by " + (hit?.outerHTML || "").slice(0, 60);
});
check("and Finish is tappable, not covered", fin === "ok", fin);
// ── Skipped a set: ticking the FINAL set of the FINAL exercise still opens minimized, even with
// an earlier set left unticked (templates often prescribe one more set than people do). ──
{
  const p2 = await b.newPage({ viewport: { width: 402, height: 874 } });
  await p2.addInitScript(([me, sess]) => {
    if (sessionStorage.getItem("s")) return; sessionStorage.setItem("s", "1");
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
    localStorage.setItem("seshd_active_session", JSON.stringify(sess)); localStorage.setItem("seshd_wstart", String(Date.now() - 6e5));
  }, [ME, SESSION]);
  await p2.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
  await p2.route("**/rest/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
    body: /profiles\?/.test(r.request().url()) ? JSON.stringify([{ id: ME, username: "momo", theme: "dark", seen_onboarding: true }]) : "[]" }));
  await p2.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
  await p2.waitForTimeout(2600);
  // The LAST unticked box is Dumbbell Fly's only set; Bench sets 2 and 3 stay unticked (skipped).
  await p2.evaluate(() => { const bs = document.querySelectorAll('[role="checkbox"][aria-checked="false"]'); bs[bs.length - 1]?.click(); });
  await p2.waitForTimeout(600);
  const left = await p2.locator('[role="checkbox"][aria-checked="false"]').count();
  const full = await p2.getByRole("button", { name: "Minimize" }).count(), mini = await p2.getByLabel("Expand rest timer").count();
  check("[control] two skipped sets are still unticked", left === 2, String(left));
  check("[skipped set] the final set of the final exercise opens minimized", full === 0 && mini === 1, `full=${full} mini=${mini}`);
  await p2.close();
}
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

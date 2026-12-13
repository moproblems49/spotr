// A WEEKLY REVIEW THAT FAILS TO REGENERATE MUST SAY SO AND OFFER A RETRY (Muse, Nov 30).
// The account made the AI call on Monday, it failed, and the sheet kept showing LAST week's review
// under "next review today" — one attempt per app run, nothing logged, no way back. This seeds a
// stale review + enough history for the gates, fails the first /api/ai call with a 504, and asserts:
// the sheet names the failure, the failure is reported to client_errors, and Try again writes the
// new review.
import { chromium } from "playwright-core";

const PORT = process.env.PORT || "8199";
const ME = "11111111-1111-4111-8111-111111111111";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const dk = (ago) => { const d = new Date(Date.now() - ago * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const set = (w, r) => ({ weight: String(w), reps: String(r), done: true, type: "normal" });
let n = 0;
const row = (ago) => ({ id: `aaaaaaaa-0000-4000-8000-00000000000${++n}`, user_id: ME, day_name: `Day ${n}`,
  duration_secs: 3000, unit: "lbs", note: null, workout_date: dk(ago),
  created_at: new Date(Date.now() - ago * 864e5).toISOString(),
  exercises: [{ name: "Barbell Bench Press", sets: [set(185, 5), set(185, 5)] }] });
const HISTORY = [row(20), row(10), row(3), row(1)];

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 428, height: 926 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.addInitScript(([me, wk]) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs",
    programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [],
    weeklyReview: { weekKey: wk, date: wk, summary: "OLD REVIEW TEXT from last week.", actions: [], stats: { sessions: 1, volume: 7800, prs: 0 } },
    profile: { username: "momo", name: "Mo" }, users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1");
  localStorage.setItem("seshd_custom_merge_v1", "1");
}, [ME, dk(14)]);
let aiCalls = 0, failNext = true;
const errors = [];
const J = (r, b, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
await page.route("**/rest/v1/**", r => {
  const u = r.request().url();
  if (/client_errors/.test(u) && r.request().method() === "POST") { errors.push(r.request().postData() || ""); return J(r, []); }
  if (/\/rest\/v1\/workout_history\?/.test(u)) return J(r, HISTORY);
  return J(r, []);
});
let aiBody = null;
await page.route("**/api/ai", r => {
  aiCalls++; try { aiBody = JSON.parse(r.request().postData() || "null"); } catch {}
  if (failNext) { failNext = false; return J(r, { error: "timeout" }, 504); }
  return J(r, { content: [{ type: "text", text: "NEW REVIEW: bench is moving.\nACTIONS:\n- Bench 190x5" }] });
});
await page.route("**/auth/v1/**", r => J(r, { access_token: "t", user: { id: ME } }));
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
for (let i = 0; i < 30 && aiCalls < 1; i++) await page.waitForTimeout(200);
check("[control] the review tried to regenerate (gates passed)", aiCalls === 1, `aiCalls=${aiCalls}`);
await page.waitForTimeout(800);
await page.getByLabel("Profile").first().click().catch(() => {});
await page.waitForTimeout(1200);
const opened = await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find(x => /weekly review/i.test((x.textContent || "").trim())); if (b) { b.click(); return true; } return false; });
await page.waitForTimeout(700);
const range = await page.evaluate(() => document.querySelector("[data-review-range]")?.innerText || "");
check("[control] the sheet opened on the stale review", opened && /OLD REVIEW/.test(await page.evaluate(() => document.body.innerText)), `opened=${opened}`);
check("the header does not promise 'next review today' over a failed review", /didn't load/.test(range) && !/next review today/.test(range), range);
check("a failure notice with Try again is shown", await page.evaluate(() => !!document.querySelector("[data-review-failed]")));
check("the failure was reported to client_errors", errors.some(e => /weekly review failed/.test(e) && /504/.test(e)), JSON.stringify(errors).slice(0, 200));
await page.evaluate(() => { const b = [...document.querySelectorAll("[data-review-failed] button")].find(x => /try again/i.test(x.textContent || "")); b && b.click(); });
for (let i = 0; i < 20 && aiCalls < 2; i++) await page.waitForTimeout(200);
await page.waitForTimeout(600);
const after = await page.evaluate(() => document.body.innerText);
check("Try again calls the AI again", aiCalls === 2, `aiCalls=${aiCalls}`);
check("the new review replaces the stale one", /NEW REVIEW/.test(after) && !/OLD REVIEW/.test(after), after.slice(0, 120).replace(/\n/g, " | "));
// The server owns the instructions now (api/ai.js MODES): the app names the job and sends no prompt.
check("the app asks for mode weekly_review and sends no system prompt", aiBody?.mode === "weekly_review" && aiBody?.system === undefined, JSON.stringify(aiBody && { mode: aiBody.mode, system: typeof aiBody.system }));
check("the failure notice is gone", await page.evaluate(() => !document.querySelector("[data-review-failed]")));
await browser.close();
console.log(`\n${fails === 0 ? "ALL PASS" : fails + " FAIL(S)"}`);
process.exit(fails ? 1 : 0);

// FIRST WORKOUT (Mo, Dec 7): a brand-new account sees "Your first workout" leading the Workout
// tab (one tap starts the program's first day), and its first finish says "Workout 1 · Done"
// with the starting numbers to beat. Both disappear once any workout is in history.
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111", PROG = "44444444-4444-4444-8444-444444444444";
const DAYS = [
  { id: "d1", name: "Upper A", exercises: [{ name: "Barbell Bench Press", reps: "3×8–12" }, { name: "Barbell Row", reps: "3×8–12" }, { name: "Overhead Press (Barbell)", reps: "3×8–12" }, { name: "Barbell Curl", reps: "2×10–15" }] },
  { id: "d2", name: "Lower A", exercises: [{ name: "Barbell Back Squat", reps: "3×5–8" }] }];
const S = (w, r) => ({ id: "s" + Math.random(), weight: String(w), reps: String(r), done: true, type: "normal" });
const SESSION = { dayId: "d1", dayName: "Upper A", programId: PROG, unit: "lbs", startedAt: Date.now() - 27e5, exercises: [
  { id: "e1", name: "Barbell Bench Press", reps: "3×8–12", sets: [S(135, 10), S(135, 9)] },
  { id: "e2", name: "Barbell Row", reps: "3×8–12", sets: [S(115, 10)] },
  { id: "e3", name: "Treadmill Run", reps: "", sets: [S(10, 1)] },
  { id: "e4", name: "Pull-Ups", reps: "", sets: [S(0, 8)] },                 // bodyweight: never a PR
  { id: "e5", name: "Barbell Bench Press", reps: "", sets: [S(115, 12)] }] }; // same lift again, lighter
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
async function boot({ history = [], session = null, active = PROG } = {}) {
  const page = await b.newPage({ viewport: { width: 402, height: 874 } });
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
  await page.addInitScript(([me, sess]) => {
    if (sessionStorage.getItem("s")) return; sessionStorage.setItem("s", "1");
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
    if (sess) { localStorage.setItem("seshd_active_session", JSON.stringify(sess)); localStorage.setItem("seshd_wstart", String(Date.now() - 27e5)); }
  }, [ME, session]);
  await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
  await page.route("**/rest/v1/**", r => {
    const u = r.request().url(), J = x => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(x) });
    if (r.request().method() !== "GET") return J([{}]);
    if (/\/rest\/v1\/(public_)?profiles\?/.test(u)) return J([{ id: ME, username: "momo", name: "Mo", theme: "dark", unit: "lbs", seen_onboarding: true, active_program_id: active }]);
    if (/\/rest\/v1\/programs\?/.test(u)) return J([{ id: PROG, user_id: ME, name: "Upper / Lower", days: DAYS }]);
    if (/\/rest\/v1\/workout_history\?/.test(u)) return J(history);
    return J([]);
  });
  await page.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2800);
  return page;
}
const OLD = [{ id: "55555555-5555-4555-8555-555555555555", user_id: ME, day_name: "Upper A", workout_date: "2026-11-01", unit: "lbs",
  created_at: "2026-11-01T18:00:00Z", duration_secs: 2400, exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "125", reps: "10", done: true, type: "normal" }] }] }];

// ── 1. New account: the card leads and starts the right day ──
{
  const page = await boot();
  const card = page.locator("[data-first-workout]");
  check("a new account sees 'Your first workout'", await card.count() === 1);
  const txt = await card.innerText().catch(() => "");
  check("it names the program's first day and its size", /Upper A/.test(txt) && /4 exercises · 11 sets/.test(txt), JSON.stringify(txt));
  check("it sits above Quick Start", await page.evaluate(() => {
    const c = document.querySelector("[data-first-workout]"), q = [...document.querySelectorAll("button")].find(x => /Quick Start/.test(x.textContent || ""));
    return !!c && !!q && c.getBoundingClientRect().top < q.getBoundingClientRect().top; }));
  if (await page.locator("[data-first-workout-start]").count()) { await page.locator("[data-first-workout-start]").click(); await page.waitForTimeout(1200); }
  const live = await page.evaluate(() => [...document.querySelectorAll("input")].map(i => i.value));
  check("Start opens the live workout for Upper A with its exercises", live.includes("Upper A") && live.includes("Barbell Bench Press") && live.includes("Barbell Curl"), JSON.stringify(live.slice(0, 8)));
  await page.close();
}
// ── 2. Someone with history: no card ──
{
  const page = await boot({ history: OLD });
  check("[control] the program list rendered", await page.getByText("ACTIVE PROGRAM").count() > 0);
  check("an account with a workout in history does not see it", await page.locator("[data-first-workout]").count() === 0);
  await page.close();
}
// ── 2b. No ACTIVE program: no card (the tab says "Start your first program" instead) ──
{
  // Only reachable as a GUEST: a signed-in load falls back to the first program as active.
  const page = await b.newPage({ viewport: { width: 402, height: 874 } });
  page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
  await page.addInitScript(([days]) => {
    if (sessionStorage.getItem("s")) return; sessionStorage.setItem("s", "1");
    localStorage.setItem("seshd_v1", JSON.stringify({ theme: "dark", unit: "lbs", activeProgramId: null,
      programs: [{ id: "p1", name: "Upper / Lower", days }], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [] }));
    localStorage.setItem("seshd_guest", "1"); localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  }, [DAYS]);
  await page.route("**/rest/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2800);
  check("[control] the no-active-program state rendered", await page.getByText(/Start your first program/).count() > 0);
  check("with no active program the card does not appear", await page.locator("[data-first-workout]").count() === 0);
  await page.close();
}
// ── 3. The first finish ──
const finish = async (page) => {
  await page.evaluate(() => { const x = [...document.querySelectorAll("button")].find(y => /^finish$/i.test((y.textContent || "").trim())); x && x.click(); });
  await page.waitForTimeout(700);
  await page.evaluate(() => { const x = [...document.querySelectorAll("button")].find(y => /^finish workout$/i.test((y.textContent || "").trim())); x && x.click(); });
  await page.waitForTimeout(1800);
};
{
  const page = await boot({ session: SESSION });
  await finish(page);
  const head = await page.locator("[data-first-finish]").innerText().catch(() => "");
  check("the first finish says 'Workout 1 · Done — You're on the board.'", /WORKOUT 1 · DONE/.test(head) && /You're on the board\./.test(head), JSON.stringify(head));
  const nums = await page.locator("[data-starting-numbers]").innerText().catch(() => "");
  check("it lists the starting numbers (top set per lift, with the unit)", /Barbell Bench Press\s*135 lbs × 10/.test(nums) && /Barbell Row\s*115 lbs × 10/.test(nums), JSON.stringify(nums));
  check("a lift done twice is listed once, at its best", (nums.match(/Barbell Bench Press/g) || []).length === 1 && !/115 lbs × 12/.test(nums), JSON.stringify(nums));
  check("a bodyweight lift is not offered as a PR to beat", nums.length > 0 && !/Pull-Ups/.test(nums), JSON.stringify(nums));
  check("a run is not a starting lift", nums.length > 0 && !/Treadmill/.test(nums), JSON.stringify(nums));
  check("it names the next day", /Next up: Lower A/.test(nums), JSON.stringify(nums));
  await page.close();
}
{
  const page = await boot({ session: SESSION, history: OLD });
  await finish(page);
  const fin = await page.locator("[data-share-image]").count();
  check("[control] a later finish reached the summary", fin > 0);
  check("a later finish is the normal one", await page.locator("[data-first-finish]").count() === 0 && await page.locator("[data-starting-numbers]").count() === 0);
  await page.close();
}
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

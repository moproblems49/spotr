// A WORKOUT SHARED AFTER MIDNIGHT MUST NOT COUNT TWICE on your own profile.
// Legacy posts (no client_id) are matched to their session by name + the post's day. Mo's Pull B
// dated May 24 was shared at 02:37 on May 25, missed its key, and Workouts read one too high.
import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 428, height: 926 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
const ME = "11111111-1111-4111-8111-111111111111";
const s = (w, r) => ({ weight: String(w), reps: String(r), done: true, type: "normal" });
const ROWS = [
  { id: "aaaaaaaa-1111-4111-8111-111111111111", user_id: ME, day_name: "Pull B", duration_secs: 3600, unit: "lbs",
    workout_date: "2026-05-24", created_at: "2026-05-24T23:50:00", exercises: [{ name: "Barbell Row", sets: [s(135,8)] }] },
  // Control: an UNPOSTED session the day before must still count.
  { id: "bbbbbbbb-1111-4111-8111-111111111111", user_id: ME, day_name: "Pull B", duration_secs: 3600, unit: "lbs",
    workout_date: "2026-05-23", created_at: "2026-05-23T18:00:00", exercises: [{ name: "Barbell Row", sets: [s(135,8)] }] },
];
const POST = { id: "cccccccc-1111-4111-8111-111111111111", user_id: ME, type: "workout", caption: "", client_id: null,
  created_at: new Date(2026, 4, 25, 2, 37).toISOString(), kudos: [], comments: [],
  workout: { name: "Pull B", duration: 3600, volume: 1080, exercises: [{ name: "Barbell Row", sets: [{ w: 135, r: 8 }] }] } };
await page.addInitScript((me) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
    workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo", name: "Mo" },
    users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "tok", refresh_token: "ref", user: { id: me, email: "mo@example.com" } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
}, ME);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
  body: JSON.stringify({ access_token: "tok", refresh_token: "ref", user: { id: ME, email: "mo@example.com" } }) }));
await page.route("**/rest/v1/**", r => {
  const u = r.request().url(); let body = "[]";
  if (/\/rest\/v1\/workout_history\?/.test(u)) body = JSON.stringify(ROWS);
  else if (/\/rest\/v1\/posts\?/.test(u)) body = JSON.stringify([POST]);
  else if (/\/rest\/v1\/(profiles|public_profiles)\?/.test(u))
    body = JSON.stringify([{ id: ME, username: "momo", name: "Mo", unit: "lbs", is_public: true, seen_onboarding: true, theme: "dark" }]);
  r.fulfill({ status: 200, contentType: "application/json", body });
});
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
await page.goto("http://127.0.0.1:8199/", { waitUntil: "load", timeout: 20000 });
await page.waitForTimeout(2500);
await page.mouse.click(363, 869); await page.waitForTimeout(2000);
const prof = await page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const m = prof.match(/(\d+) Workouts?\b/);
check("[control] the profile rendered its Workouts count", !!m, prof.slice(0, 200));
check("the after-midnight share and its session count once (2 workouts, not 3)", m && m[1] === "2", m && m[0]);
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

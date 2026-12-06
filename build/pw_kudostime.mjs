// A LIKE IS DATED BY WHEN IT HAPPENED, NOT BY THE POST IT IS ON.
// Mo (Dec 4): a like that just arrived on a 4-day-old workout read "4d" in Activity, because the
// row took the post's createdAt — kudos were loaded as bare user ids with no time.
import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 428, height: 926 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
const ME = "11111111-1111-4111-8111-111111111111", LIKER = "22222222-2222-4222-8222-222222222222", OLD = "33333333-3333-4333-8333-333333333333";
const t = (ago) => new Date(Date.now() - ago).toISOString();
await page.addInitScript((me) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
    workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], groups: [], users: [] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: me, email: "m@e.com" } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_activity_rebaselined_v4", "1"); localStorage.setItem("seshd_seen_activity_count", "0");
}, ME);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
  body: JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: ME, email: "m@e.com" } }) }));
await page.route("**/rest/v1/**", r => {
  const u = r.request().url(); let body = "[]";
  if (/\/rest\/v1\/(profiles|public_profiles)\?/.test(u)) body = JSON.stringify([
    { id: ME, username: "momo", name: "Mo", unit: "lbs", is_public: true, seen_onboarding: true, theme: "dark" },
    { id: LIKER, username: "sam", name: "Sam", is_public: true },
    { id: OLD, username: "olga", name: "Olga", is_public: true }]);
  else if (/\/rest\/v1\/posts\?/.test(u)) body = JSON.stringify([{
    id: "p-mine", user_id: ME, caption: "pull day", type: "text", created_at: t(4.5 * 864e5),
    // A fresh like and a control like given on the day of posting.
    kudos: [{ user_id: LIKER, created_at: t(5 * 60e3) }, { user_id: OLD, created_at: t(4.5 * 864e5 - 60e3) }],
    // A 2-day-old comment: the fresh like must sort ABOVE it (on the old code it sorted below).
    comments: [{ id: "c1", user_id: OLD, text: "solid", likes: [], created_at: t(2 * 864e5) }] }]);
  r.fulfill({ status: 200, contentType: "application/json", body });
});
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
await page.goto("http://127.0.0.1:8199/", { waitUntil: "load", timeout: 20000 });
await page.waitForTimeout(2500);
await page.getByLabel("Activity").click(); await page.waitForTimeout(1500);
// Both likes are on ONE post, so since Dec 6 they are ONE grouped row ("sam and 1 other liked
// your post"), named after the newest liker and dated by that like — not by the post.
const rows = await page.evaluate(() => [...document.querySelectorAll("[data-activity-row]")]
  .map(d => d.innerText.replace(/\s+/g, " ")).filter(t => /liked your post/.test(t)));
check("[control] the two likes render as one grouped row", rows.length === 1, JSON.stringify(rows));
const g = rows[0] || "";
check("it names the newest liker (sam), with 1 other", /\bsam and 1 other liked your post/.test(g), g);
check("it reads 5m (the fresh like), not the post's 4d", /\b5m\b/.test(g) && !/\b4d\b/.test(g), g);
const order = await page.evaluate(() => { const s = document.body.innerText; return [s.indexOf("liked your post"), s.indexOf("olga commented")]; });
check("the fresh like sorts above a 2-day-old comment", order[0] >= 0 && order[1] >= 0 && order[0] < order[1], JSON.stringify(order));
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

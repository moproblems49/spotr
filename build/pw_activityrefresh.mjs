// ACTIVITY: likes dated by when they happened, NEW rows marked, and pull-to-refresh.
// Mo (Dec 5): "got 3 notifications today about getting kudos, but when I checked it just shows
// the date of the posts, also doesn't show which ones are the new notifications, and no pull
// down to refresh". His real likes landed on posts from Aug 5 / Oct 30 / Nov 17, so the fixture
// uses MONTHS-old posts, and boots with a feed cache written by a build that never stored like
// times (kudos present, kudosAt absent) — the shape every phone that updated is holding.
import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 428, height: 926 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.setDefaultTimeout(4000);
const ME = "11111111-1111-4111-8111-111111111111", ALEX = "22222222-2222-4222-8222-222222222222";
const ago = (ms) => Date.now() - ms;
const iso = (ms) => new Date(ms).toISOString();
const D = 864e5;
const posts = [
  { id: "aaaaaaaa-0000-4000-8000-000000000001", at: ago(122 * D), likeAt: ago(20 * 60e3) },   // Aug-ish
  { id: "aaaaaaaa-0000-4000-8000-000000000002", at: ago(36 * D),  likeAt: ago(25 * 60e3) },
  { id: "aaaaaaaa-0000-4000-8000-000000000003", at: ago(18 * D),  likeAt: ago(30 * 60e3) },
  // A like from a week ago: seen on a previous open, so it must NOT be marked new.
  { id: "aaaaaaaa-0000-4000-8000-000000000004", at: ago(20 * D),  likeAt: ago(7 * D) },
];
let fetchCount = 0;
await page.addInitScript(({ me, posts, alex, seenAt }) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
    workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], groups: [], users: [] }));
  // The cache an older build wrote: likes with no times.
  localStorage.setItem("seshd_feed_cache", JSON.stringify(posts.map(p => ({ id: p.id, userId: me, caption: "lift " + p.id.slice(-1),
    type: "text", createdAt: p.at, kudos: [alex], comments: [] }))));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: me, email: "m@e.com" } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_activity_rebaselined_v4", "1");
  localStorage.setItem("seshd_seen_activity_count", "1");
  if (seenAt && !localStorage.getItem("seshd_activity_seen_at")) localStorage.setItem("seshd_activity_seen_at", String(seenAt));
}, { me: ME, posts, alex: ALEX, seenAt: process.env.NO_SEEN_AT ? null : ago(3 * D) });
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
  body: JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: ME, email: "m@e.com" } }) }));
let extraLike = false;
const restHandler = r => {
  const u = r.request().url(); let body = "[]";
  if (/\/rest\/v1\/(profiles|public_profiles)\?/.test(u)) body = JSON.stringify([
    { id: ME, username: "momo", name: "Mo", unit: "lbs", is_public: true, seen_onboarding: true, theme: "dark" },
    { id: ALEX, username: "alexlifts", name: "Alex", is_public: true }]);
  else if (/\/rest\/v1\/posts\?/.test(u)) {
    fetchCount++;
    const rows = posts.map(p => ({ id: p.id, user_id: ME, caption: "lift " + p.id.slice(-1), type: "text", created_at: iso(p.at),
      kudos: [{ user_id: ALEX, created_at: iso(p.likeAt) }], comments: [] }));
    if (extraLike) rows.push({ id: "aaaaaaaa-0000-4000-8000-000000000009", user_id: ME, caption: "lift 9", type: "text",
      created_at: iso(ago(60 * D)), kudos: [{ user_id: ALEX, created_at: iso(ago(60e3)) }], comments: [] });
    rows.sort((a, c) => c.created_at.localeCompare(a.created_at));
    body = JSON.stringify(rows);
  }
  r.fulfill({ status: 200, contentType: "application/json", body });
};
await page.route("**/rest/v1/**", restHandler);
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const rows = () => page.evaluate(() => [...document.querySelectorAll("[data-activity-row]")].map(el => ({
  text: el.innerText.replace(/\s+/g, " "), isNew: el.getAttribute("data-activity-new") === "1" })));
await page.goto("http://127.0.0.1:8199/", { waitUntil: "load", timeout: 20000 });
await page.waitForTimeout(3000);
await page.getByLabel("Activity").click(); await page.waitForTimeout(1500);
let r1 = await rows();
check("[control] four like rows render", r1.length === 4, JSON.stringify(r1));
const fresh = r1.filter(r => /\b(20|25|30)m\b/.test(r.text));
check("the three likes from today read their own minutes, not the post's date", fresh.length === 3, JSON.stringify(r1.map(r => r.text)));
check("today's three likes are the top three rows", r1.slice(0, 3).every(r => /\bm\b|\d+m\b/.test(r.text)), JSON.stringify(r1.map(r => r.text)));
check("the three likes since the last open are marked new", r1.filter(r => r.isNew).length === 3 && r1.slice(0, 3).every(r => r.isNew), JSON.stringify(r1));
check("the week-old like is not marked new", r1[3] && !r1[3].isNew, JSON.stringify(r1[3]));
const dot = await page.locator('[data-activity-new="1"] [aria-label="New"]').count();
check("a new row carries a labelled marker", dot === 3, String(dot));

// Pull down to refresh: a real touch drag on the list.
extraLike = true;
const before = fetchCount;
const first = await page.locator("[data-activity-row]").first().boundingBox();
const x = first.x + first.width / 2, y0 = first.y + 10;
const cdp = await ctx.newCDPSession(page);
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0 }] });
for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y0 + i * 20 }] }); await page.waitForTimeout(16); }
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await page.waitForTimeout(2500);
check("pulling the list down refetches", fetchCount > before, `${before} -> ${fetchCount}`);
const r2 = await rows();
check("the like that arrived meanwhile shows up after the pull", r2.length === 5 && /\b1m\b|now/i.test(r2[0].text), JSON.stringify(r2.map(r => r.text)));

// Reopen: the rows seen on the last open are no longer new.
await page.getByLabel("Back").first().click(); await page.waitForTimeout(600);
await page.getByLabel("Activity").click(); await page.waitForTimeout(1200);
const r3 = await rows();
check("after reopening, nothing already seen is marked new", r3.length === 5 && r3.filter(r => r.isNew).length === 0, JSON.stringify(r3));
// ── First open after the update (no saved "last opened" time): the badge count picks the new
// rows. Audit: the heart marked Activity seen in its own click handler, so the snapshot read an
// unread count of 0 and nothing was ever marked on this path.
{
  const p2 = await b.newPage({ viewport: { width: 428, height: 926 } });
  await p2.addInitScript(({ me, posts, alex }) => {
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
      workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], groups: [], users: [] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: me, email: "m@e.com" } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
    localStorage.setItem("seshd_activity_rebaselined_v4", "1");
    if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("seshd_seen_activity_count", "1"); localStorage.removeItem("seshd_activity_seen_at"); }
  }, { me: ME, posts, alex: ALEX });
  extraLike = false;
  await p2.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: ME, email: "m@e.com" } }) }));
  await p2.route("**/rest/v1/**", restHandler);
  await p2.goto("http://127.0.0.1:8199/", { waitUntil: "load", timeout: 20000 });
  await p2.waitForTimeout(3000);
  await p2.getByLabel("Activity").click(); await p2.waitForTimeout(1500);
  const f = await p2.evaluate(() => [...document.querySelectorAll("[data-activity-row]")].map(el => el.getAttribute("data-activity-new") === "1"));
  check("[first open] badge of 3 → the newest three rows are marked new", f.length === 4 && f.filter(Boolean).length === 3 && f[0] && f[1] && f[2] && !f[3], JSON.stringify(f));
}
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

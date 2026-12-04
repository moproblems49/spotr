// MUSE'S NINTH PASS (Dec 4): a pending follow request must read "Requested" on Discover, and the
// Weekly Review's tiles must name the top-set lift and show volume to one decimal like Friends
// Activity (95,470 read "95k" beside "95.5k").
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111", DAK = "22222222-2222-4222-8222-222222222222", PAL = "33333333-3333-4333-8333-333333333333";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 428, height: 926 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.addInitScript((me) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
    workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [],
    weeklyReview: { weekKey: "2026-01-04", date: "2026-01-04", summary: "Solid week.", actions: [],
      stats: { sessions: 5, volume: 95470, prs: 7, topSet: { weight: 390, reps: 8, lift: "Hack Squat" } } },
    users: [{ id: me, username: "alex", name: "Alex", followers: [], following: [] }] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
}, ME);
const J = (r, body) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
let follows = [{ follower_id: ME, following_id: DAK, status: "pending", created_at: new Date().toISOString() }];
const posts = [];
await page.route("**/auth/v1/**", r => J(r, { access_token: "t", refresh_token: "r", user: { id: ME } }));
await page.route("**/rest/v1/**", r => {
  const u = r.request().url(), m = r.request().method();
  if (m === "POST" && /\/rest\/v1\/follows/.test(u)) { posts.push(u); return r.fulfill({ status: 409, contentType: "application/json", body: '{"code":"23505"}' }); }
  if (/\/rest\/v1\/(profiles|public_profiles)\?/.test(u)) return J(r, [
    { id: ME, username: "alex", name: "Alex", unit: "lbs", is_public: true, seen_onboarding: true, theme: "dark" },
    { id: DAK, username: "dak", name: "Dakota", is_public: false },
    { id: PAL, username: "pal", name: "Pal", is_public: true }]);
  if (/\/rest\/v1\/follows\?/.test(u)) {
    const acc = /status=eq\.accepted/.test(u);
    return J(r, acc ? follows.filter(f => f.status === "accepted").map(f => ({ following_id: f.following_id })) : follows);
  }
  return J(r, []);
});
await page.goto("http://127.0.0.1:8199/", { waitUntil: "load", timeout: 20000 });
await page.waitForTimeout(2500);
await page.locator('button[aria-label="Discover"]').first().click(); await page.waitForTimeout(1500);
const btn = async (id) => page.evaluate((i) => document.querySelector(`[data-follow-btn="${i}"]`)?.innerText || null, id);
check("[control] a public account still offers Follow", (await btn(PAL)) === "Follow", await btn(PAL));
check("a pending request to a private account reads Requested", (await btn(DAK)) === "Requested", await btn(DAK));
await page.evaluate((i) => document.querySelector(`[data-follow-btn="${i}"]`)?.click(), DAK); await page.waitForTimeout(600);
check("tapping Requested does not send the request again", posts.length === 0, String(posts.length));
// Weekly Review tiles.
await page.locator('button[aria-label="Profile"]').first().click(); await page.waitForTimeout(1200);
const opened = await page.evaluate(() => { const x = [...document.querySelectorAll("button")].find(e => /weekly review/i.test(e.textContent || "")); if (x) { x.click(); return true; } return false; });
await page.waitForTimeout(800);
const txt = await page.evaluate(() => document.body.innerText);
check("[control] the Weekly Review opened", opened && /Solid week/.test(txt), String(opened));
check("volume shows one decimal (95.5k), matching Friends Activity", /95\.5k/.test(txt) && !/\b95klbs/.test(txt.replace(/\s/g, "")), (txt.match(/9\d[.\d]*k/) || [""])[0]);
check("the top-set tile names the lift", (await page.evaluate(() => document.querySelector("[data-topset-lift]")?.innerText || "")) === "Hack Squat");
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

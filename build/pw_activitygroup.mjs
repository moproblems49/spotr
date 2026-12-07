// ACTIVITY GROUPS LIKES INSTAGRAM-STYLE, AND COMMENT LIKES ACTUALLY SAVE (Mo, Dec 6).
// 1. Three likes on one post read as ONE row "x and 2 others liked your post"; two likes on my
//    comment read "y and 1 other liked your comment", dated by when the newest like happened.
// 2. Dismissing a grouped row hides every like in it.
// 3. Liking someone else's comment goes through the toggle_comment_like RPC — the old PATCH was
//    refused by RLS for anyone but the comment's author, so the like silently vanished.
import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 428, height: 926 } });
page.setDefaultTimeout(4000);
const ME = "11111111-1111-4111-8111-111111111111";
const U = n => `22222222-2222-4222-8222-00000000000${n}`;
const ago = ms => new Date(Date.now() - ms).toISOString();
const D = 864e5, POST = "aaaaaaaa-0000-4000-8000-000000000001", POST2 = "aaaaaaaa-0000-4000-8000-000000000002";
const OTHER_POST = "bbbbbbbb-0000-4000-8000-000000000001", MYC = "cccccccc-0000-4000-8000-000000000001", THEIRC = "cccccccc-0000-4000-8000-000000000002";
const rpcCalls = [], patches = [];
let hangRpc = false;
await page.addInitScript(me => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], groups: [], users: [] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: me, email: "m@e.com" } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_activity_rebaselined_v4", "1"); localStorage.setItem("seshd_seen_activity_count", "0");
  if (!sessionStorage.getItem("s")) { sessionStorage.setItem("s", "1"); localStorage.setItem("seshd_activity_seen_at", String(Date.now() - 3 * 864e5)); }
}, ME);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: ME, email: "m@e.com" } }) }));
await page.route("**/rest/v1/**", r => {
  const u = r.request().url(), m = r.request().method();
  const J = x => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(x) });
  if (/\/rpc\/toggle_comment_like/.test(u)) { rpcCalls.push(r.request().postData()); if (hangRpc) return; return J({ likes: [ME], likes_at: { [ME]: new Date().toISOString() } }); }
  if (m === "PATCH" && /\/comments\?/.test(u)) { patches.push(u); return J([]); }
  if (m !== "GET") return J([{}]);
  if (/\/rest\/v1\/(profiles|public_profiles)\?/.test(u)) return J([
    { id: ME, username: "momo", name: "Mo", is_public: true, seen_onboarding: true, theme: "dark" },
    ...[1, 2, 3, 4, 5].map(n => ({ id: U(n), username: `lifter${n}`, name: `L${n}`, is_public: true }))]);
  if (/\/rest\/v1\/comments\?user_id=eq\./.test(u)) return J([{ id: MYC, post_id: OTHER_POST, text: "nice pull", created_at: ago(20 * D),
    likes: [U(4), U(5)], likes_at: { [U(4)]: ago(2 * 3600e3), [U(5)]: ago(30 * 60e3) }, posts: { id: OTHER_POST, user_id: U(1) } }]);
  if (/\/rest\/v1\/posts\?/.test(u)) return J([
    { id: POST, user_id: ME, caption: "pull day", type: "text", created_at: ago(40 * D),
      kudos: [{ user_id: U(1), created_at: ago(3 * 3600e3) }, { user_id: U(2), created_at: ago(10 * 60e3) }, { user_id: U(3), created_at: ago(5 * 3600e3) }], comments: [] },
    { id: POST2, user_id: ME, caption: "legs", type: "text", created_at: ago(10 * D), kudos: [{ user_id: U(1), created_at: ago(4 * D) }], comments: [] },
    { id: OTHER_POST, user_id: U(1), caption: "their post", type: "text", created_at: ago(1 * D), kudos: [],
      comments: [{ id: THEIRC, user_id: U(1), text: "pr today", likes: [], likes_at: {}, created_at: ago(1 * D) }] }]);
  return J([]);
});
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.goto("http://127.0.0.1:8199/", { waitUntil: "load", timeout: 20000 });
await page.waitForTimeout(3000);
await page.getByLabel("Activity").click(); await page.waitForTimeout(1500);
const rows = () => page.evaluate(() => [...document.querySelectorAll("[data-activity-row]")].map(el => ({ type: el.dataset.activityRow, text: el.innerText.replace(/\s+/g, " "), isNew: el.dataset.activityNew === "1" })));
let r = await rows();
const kudos = r.filter(x => x.type === "kudos"), clike = r.filter(x => x.type === "comment_like");
check("[control] Activity rendered rows", r.length > 0, JSON.stringify(r));
check("three likes on one post are ONE row", kudos.length === 2, JSON.stringify(kudos.map(x => x.text)));
const big = kudos.find(x => /others/.test(x.text));
check("it reads 'lifter2 and 2 others liked your post' (newest liker named)", big && /\blifter2 and 2 others liked your post/.test(big.text), big?.text);
check("it carries the newest like's time (10m), not the post's", big && /\b10m\b/.test(big.text), big?.text);
check("it is marked new", big && big.isNew);
const single = kudos.find(x => !/others?/.test(x.text));
check("[control] a single like still reads normally and is not new (4 days ago)", single && /\blifter1 liked your post/.test(single.text) && !single.isNew, single?.text);
check("two likes on my comment are one row, 'and 1 other', dated 30m", clike.length === 1 && /\blifter5 and 1 other liked your comment/.test(clike[0].text) && /\b30m\b/.test(clike[0].text), JSON.stringify(clike.map(x => x.text)));
// Dismiss the grouped post row: all three likes go.
const idx = r.findIndex(x => x === big);
await page.locator("[data-activity-row]").nth(idx).getByLabel("Dismiss").click(); await page.waitForTimeout(500);
r = await rows();
check("dismissing the grouped row hides all three likes", !r.some(x => /pull day|others liked your post/.test(x.text)) && r.filter(x => x.type === "kudos").length === 1, JSON.stringify(r.map(x => x.text)));
const hidden = await page.getByText(/Show 3 hidden/).count();
check("and 'Show 3 hidden' offers them back", hidden === 1);
// Like someone else's comment from the post view.
await page.evaluate(id => window.dispatchEvent(new CustomEvent("seshd:open-post", { detail: { id } })), OTHER_POST);
await page.waitForTimeout(1500);
// The post view shows one comment collapsed; the Comments button opens the list with like buttons.
await page.evaluate(() => { const bs = [...document.querySelectorAll('button[aria-label="Comments"]')]; bs[bs.length - 1]?.click(); });
await page.waitForTimeout(500);
const likeBtn = page.locator('[aria-label*="ike comment" i], [aria-label*="Like" i]').filter({ hasNot: page.locator("[data-activity-row]") });
const n = await page.evaluate(() => [...document.querySelectorAll("button")].filter(b => /like/i.test(b.getAttribute("aria-label") || "") && /comment/i.test(b.getAttribute("aria-label") || "")).length);
if (n) {
  await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find(b => /like/i.test(b.getAttribute("aria-label") || "") && /comment/i.test(b.getAttribute("aria-label") || "")); b.click(); });
  await page.waitForTimeout(800);
}
check("[control] the post view shows a comment like button", n > 0, String(n));
check("liking a comment calls toggle_comment_like", rpcCalls.length === 1 && rpcCalls[0].includes(THEIRC), JSON.stringify(rpcCalls));
check("and never PATCHes the comment row", patches.length === 0, JSON.stringify(patches));
// A like request that never answers must give up (20s), say so, and leave the button usable.
// Before the fix sb.rpc had no timeout: the in-flight guard stayed set and every later tap on that
// comment's like was silently ignored (audit, Dec 7).
hangRpc = true;
const clickLike = () => page.evaluate(() => { const b = [...document.querySelectorAll('button[aria-label="Like comment"]')].pop(); b?.click(); });
const before = rpcCalls.length;
await clickLike();
await page.waitForTimeout(21500);
const toasted = await page.getByText("Couldn't save like").count();
check("[timeout] a hung like request gives up and says so", toasted > 0);
hangRpc = false;
await page.waitForTimeout(3500);
await clickLike(); await page.waitForTimeout(800);
check("[timeout] and the next tap sends a new request", rpcCalls.length === before + 2, `${before} -> ${rpcCalls.length}`);
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

// CHATS UNDER REAL CONDITIONS (Dec 22 2026 audit). pw_groupchat drives an instant server that never
// fails; every bug here needed a slow, failing, long or shared-phone chat to show itself.
// Scenarios are independent browser contexts, run together.
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111", PAL = "22222222-2222-4222-8222-222222222222",
  BLK = "55555555-5555-4555-8555-555555555555", GRP = "66666666-6666-4666-8666-666666666666";
const pid = n => "77777777-7777-4777-8777-" + String(n).padStart(12, "0");
const T0 = Date.now() - 5000 * 60000;
const when = n => new Date(T0 + n * 60000).toISOString();
const post = (n, o = {}) => ({ id: pid(n), group_id: GRP, user_id: PAL, type: "text", caption: "msg " + n, image_url: null, workout: null, reactions: {}, reply_to: null, created_at: when(n), client_id: null, ...o });
const many = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => post(a + i));
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await wait(120); } return v; };
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d !== undefined ? " — " + d : ""}`); } };

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
async function mk(S = {}) {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  page.on("pageerror", e => { fails++; console.log("PAGEERROR", e.message.slice(0, 200)); });
  Object.assign(S, { posts: S.posts || [], dms: S.dms || [], log: [], members: S.members || [ME, PAL, BLK], me: ME });
  await page.addInitScript(([me]) => {
    if (localStorage.getItem("seeded")) return; localStorage.setItem("seeded", "1");
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, posts: [], groups: [], users: [] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "tok", refresh_token: "ref", user: { id: me, email: "a@example.com" } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  }, [ME]);
  const json = (r, x, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(x) }).catch(() => {});
  await page.route("**/auth/v1/**", r => { S.log.push(["AUTH", r.request().url()]); return json(r, { access_token: S.newTok || "tok", refresh_token: "ref", user: { id: S.me, email: "a@example.com" } }); });
  await page.route("**/storage/v1/**", async r => {
    const q = r.request(), a = q.headers()["authorization"] || ""; S.log.push(["STORAGE " + q.method(), q.url(), a]);
    if (S.expired && a.includes(S.expired)) return json(r, { statusCode: "403", error: "Unauthorized", message: '"exp" claim timestamp check failed' }, 400);
    if (/object\/sign/.test(q.url()) && q.method() === "POST") return json(r, { signedURL: "/object/sign/x.png?t=1" });
    if (q.method() === "GET") return r.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="520"><rect width="260" height="520" fill="red"/></svg>` });
    return json(r, { Key: "k" });
  });
  await page.route("**/rest/v1/**", async r => {
    const q = r.request(), u = decodeURIComponent(q.url()), m = q.method(), a = q.headers()["authorization"] || "";
    const body = () => JSON.parse(q.postData() || "{}"); S.log.push([m, u.split("/rest/v1/")[1], q.postData()]);
    if (S.expired && a.includes(S.expired)) return json(r, { message: "JWT expired" }, 401);
    if (S.hook && await S.hook({ u, m, body, r, json })) return;
    const mem = S.members.includes(S.me);
    if (/rpc\/group_inbox/.test(u)) { const l = S.posts.at(-1); return json(r, mem ? [{ group_id: GRP, name: "Gym Crew", description: "", created_by: PAL, member_ids: S.members, last_id: l?.id || null, last_user_id: l?.user_id, last_type: l?.type, last_caption: l?.caption, last_at: l?.created_at, unread: 0, muted: false }] : []); }
    if (/rpc\/group_read_state/.test(u)) return json(r, S.readState || []);
    if (/rpc\/react_group_post/.test(u)) { const x = body(), p = S.posts.find(p => p.id === x.p_post); p.reactions = { ...p.reactions, [S.me]: x.p_emoji }; return json(r, p.reactions); }
    if (/rpc\//.test(u)) return json(r, null);
    if (/v1\/group_posts/.test(u) && m === "POST") { const row = { reactions: {}, reply_to: null, image_url: null, workout: null, ...body(), created_at: new Date().toISOString() }; S.posts.push(row); return json(r, [row], 201); }
    if (/v1\/group_posts\?group_id=eq/.test(u)) {
      const lim = Number(u.match(/limit=(\d+)/)?.[1] || 1000), before = u.match(/created_at=lte?\.([^&]+)/)?.[1], not = u.match(/id=neq\.([^&]+)/)?.[1];
      return json(r, mem ? S.posts.filter(p => (!before || p.created_at <= before) && p.id !== not).slice(-lim).reverse() : []);
    }
    if (/v1\/group_posts\?id=(in|eq)/.test(u)) { const ids = u.match(/id=(?:in\.\(|eq\.)([^)&]+)/)[1].split(","); return json(r, mem ? S.posts.filter(p => ids.includes(p.id)) : []); }
    if (/v1\/group_member_state|v1\/typing_status/.test(u)) return json(r, []);
    if (/v1\/groups/.test(u)) return json(r, mem ? [{ id: GRP, name: "Gym Crew", created_by: PAL, member_ids: S.members }] : []);
    if (/v1\/messages/.test(u) && m === "GET") {
      const lim = Number(u.match(/limit=(\d+)/)?.[1] || 1000);
      const mine = S.dms.filter(d => d.sender_id === S.me || d.recipient_id === S.me);
      return json(r, /order=created_at\.asc/.test(u) ? mine.slice(0, lim) : mine.slice().reverse().slice(0, lim));
    }
    if (/blocked_users/.test(u) && m === "GET") return json(r, S.blk ? [{ blocked_id: BLK }] : []);
    if (/public_profiles/.test(u)) return json(r, [[ME, "momo", "Mo"], [PAL, "pally", "Pally Pal"], [BLK, "blocky", "Blocky Bob"]].map(([id, username, name]) => ({ id, username, name, is_public: true })));
    if (/v1\/profiles/.test(u)) return json(r, [{ id: S.me, username: "u" + S.me[0], name: "x", unit: "lbs", is_public: true, seen_onboarding: true, theme: "dark" }]);
    return json(r, []);
  });
  const base = `http://127.0.0.1:${process.env.PORT || 8199}/`;
  const go = async () => { await page.goto(base, { waitUntil: "load" }); await page.locator('[aria-label="Messages"]').first().waitFor({ timeout: 15000 }); await wait(1500); };
  const inbox = async () => { await page.locator('[aria-label="Messages"]').first().click({ force: true }); await wait(900); };
  const open = async () => { await inbox(); await page.locator(`[data-group-thread="${GRP}"]`).click(); await page.locator('input[aria-label="Message"]').waitFor(); await wait(900); };
  const body = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
  // The chat's own scroller, found from a message so it works whatever the markup.
  const list = () => page.evaluate(() => {
    let e = document.querySelector("[data-group-msg]"); while (e && !/auto|scroll/.test(getComputedStyle(e).overflowY)) e = e.parentElement;
    return e ? { top: e.scrollTop, gap: Math.round(e.scrollHeight - e.scrollTop - e.clientHeight), n: e.querySelectorAll("[data-group-msg]").length } : null; });
  const scrollTo = y => page.evaluate(y => { let e = document.querySelector("[data-group-msg]"); while (e && !/auto|scroll/.test(getComputedStyle(e).overflowY)) e = e.parentElement; e.scrollTop = y; }, y);
  const box = page.locator('input[aria-label="Message"]'), sendBtn = page.locator('button[aria-label="Send"]');
  return { page, S, go, inbox, open, body, list, scrollTo, box, sendBtn, close: () => ctx.close() };
}
const isPoll = (u, m) => m === "GET" && /v1\/group_posts\?group_id=eq/.test(u) && !/created_at=lte|client_id|image_url=/.test(u);

const scenarios = {
  // Mo hands the phone over: nothing typed or read by the last person may still be there.
  async sharedPhone() {
    const dm = (n, s, t) => ({ id: pid(n), sender_id: s, recipient_id: s === PAL ? ME : PAL, text: t, created_at: when(n), read_at: when(n) });
    const c = await mk({ posts: many(1, 3), dms: [dm(1, PAL, "SECRET THREAD"), { ...dm(2, PAL, "for the second person"), recipient_id: BLK }] });
    await c.go(); await c.open(); await c.box.fill("PRIVATE DRAFT"); await wait(200);
    await c.page.locator('button[aria-label="Back"]').last().click(); await wait(600);
    await c.page.locator("text=SECRET THREAD").first().click(); await wait(1200);
    check("1a. [control] the first person sees their own thread", /SECRET THREAD/.test(await c.body()));
    await c.page.locator('button[aria-label="Back"]').last().click(); await wait(500);
    await c.page.locator('button[aria-label="Back"]').last().click(); await wait(500);
    // Session swap in the SAME page (module state survives, as it does on a phone).
    c.S.me = BLK;
    c.S.hook = async ({ u, m, r, json }) => { if (/v1\/messages\?or=\(and/.test(u) && m === "GET") { await json(r, { message: "x" }, 500); return true; } };
    await c.page.locator('[aria-label="Profile"]').last().click({ force: true }); await wait(900);
    await c.page.locator('[aria-label="Settings"]').first().click({ force: true }); await wait(900);
    await c.page.getByText("Sign Out", { exact: true }).last().click({ force: true }); await wait(700);
    await c.page.getByRole("button", { name: /^Sign Out$/i }).last().click({ force: true }).catch(() => {}); await wait(1200);
    const signIn = c.page.getByText(/sign in/i).last(); await signIn.click({ force: true }).catch(() => {}); await wait(700);
    await c.page.locator('input[type="email"], input[autocomplete="username"]').first().fill("b@example.com");
    await c.page.locator('input[type="password"]').first().fill("password123");
    await c.page.getByRole("button", { name: /^Sign In$/i }).last().click(); await wait(3500);
    const inApp = await c.page.locator('[aria-label="Messages"]').count() > 0;
    check("1b. [control] the second person is signed in", inApp, (await c.body()).slice(0, 160));
    if (!inApp) return c.close();
    await c.open();
    check("1c. the second person's composer is empty", (await c.box.inputValue()) === "", await c.box.inputValue());
    await c.page.locator('button[aria-label="Back"]').last().click(); await wait(600);
    await c.page.locator("text=for the second person").first().click(); await wait(1200);
    const dmText = await c.body();
    check("1d. [control] a DM with someone both of them know is open, and its load failed", await c.page.locator('input[placeholder="Message…"]').count() === 1);
    check("1e. the first person's private thread isn't in it", !/SECRET THREAD/.test(dmText));
    await c.close();
  },
  async longDm() {
    const c = await mk({ dms: Array.from({ length: 301 }, (_, i) => ({ id: pid(i + 1), sender_id: PAL, recipient_id: ME, text: "dm " + (i + 1), created_at: when(i + 1), read_at: when(1) })) });
    await c.go(); await c.inbox(); await c.page.locator("text=dm 301").first().click(); await wait(1500);
    const chat = await c.page.evaluate(() => [...document.querySelectorAll("div")].filter(d => d.childElementCount === 0 || d.children.length < 2).map(d => d.innerText).filter(t => /^dm \d+$/.test(t || "")));
    check("2. a DM thread past 300 messages shows the newest one", chat.filter(t => t === "dm 301").length >= 2, `last=${chat.at(-1)}`);
    await c.close();
  },
  async scrolling() {
    const c = await mk({ posts: many(1, 260) });
    await c.go(); await c.open();
    check("3a. opens at the newest message", (await c.list()).gap < 5, JSON.stringify(await c.list()));
    c.S.posts.push(post(300, { caption: "fresh one" }));
    await until(async () => /fresh one/.test(await c.body())); await wait(300);
    check("3b. with a full page loaded, a new message scrolls into view", (await c.list()).gap < 5, JSON.stringify(await c.list()));
    await c.scrollTo(2000); await wait(300);
    const before = await c.list(); c.S.posts.push(post(301, { caption: "while reading" }));
    await until(async () => /while reading/.test(await c.body())); await wait(300);
    const after = await c.list();
    check("3c. reading older messages, a new one does not pull you down", Math.abs(after.top - before.top) < 80, JSON.stringify([before, after]));
    check("3d. it offers a way down instead", await c.page.locator("[data-new-below]").count() === 1);
    await c.page.locator("[data-new-below]").click({ timeout: 1500 }).catch(() => {}); await wait(300);
    check("3e. which goes to the newest", (await c.list()).gap < 5);
    await c.scrollTo(2000); await wait(200); await c.scrollTo(1900); await wait(300);
    c.S.posts.pop(); await until(async () => !/while reading/.test(await c.body())); await wait(200);
    check("3j. deleting the newest message isn't announced as a new one", await c.page.locator("[data-new-below]").count() === 0 && Math.abs((await c.list()).top - 1900) < 80, JSON.stringify(await c.list()));
    c.S.posts.push(post(302, { caption: "back again" })); await until(async () => /back again/.test(await c.body())); await c.scrollTo(1e6); await wait(300);
    await c.page.evaluate(() => document.documentElement.style.setProperty("--seshd-kb", "336px")); await wait(700);
    check("3f. opening the keyboard keeps the newest message in view", (await c.list()).gap < 5, JSON.stringify(await c.list()));
    await c.page.evaluate(() => document.documentElement.style.removeProperty("--seshd-kb")); await wait(500);
    await c.scrollTo(0);
    const older = await until(async () => (await c.list()).n >= 262, 4000);
    const l = await c.list();
    check("3g. scrolling to the top loads older messages", !!older, JSON.stringify(l));
    check("3h. and keeps your place", l.top > 500, JSON.stringify(l));
    await wait(4500);
    check("3i. older messages survive the next refresh", (await c.list()).n >= 262, JSON.stringify(await c.list()));
    await c.close();
  },
  async photoAtEnd() {
    const c = await mk({ posts: [...many(1, 30), post(31, { type: "photo", caption: "", image_url: `${GRP}/a.jpg` })] });
    await c.go(); await c.open(); await wait(1200);
    const shown = await c.page.evaluate(() => { const i = document.querySelector("[data-bubble] img"); return i ? { h: i.clientHeight, alt: i.alt } : null; });
    check("4a. [control] the photo loaded taller than its placeholder", shown?.h > 200, JSON.stringify(shown));
    check("4b. a photo at the end is fully in view", (await c.list()).gap < 5, JSON.stringify(await c.list()));
    check("4c. it says whose photo it is", /Photo from Pally/.test(shown?.alt || ""), shown?.alt);
    await c.close();
  },
  async removedWhileOpen() {
    const c = await mk({ posts: many(1, 3) });
    await c.go(); await c.open(); c.S.members = [PAL, BLK];
    await until(async () => /isn't available/.test(await c.body()), 7000);
    const t = await c.body();
    check("5. being removed says so instead of showing an empty chat", /isn't available any more/.test(t) && !/Say hi, or share/.test(t), t.slice(-200) + JSON.stringify(c.S.log.slice(-8)));
    await c.close();
  },
  async failedLoad() {
    let down = true;
    const c = await mk({ posts: many(1, 3), hook: async ({ u, m, r, json }) => { if (down && (isPoll(u, m) || /rpc\/group_inbox/.test(u))) { await json(r, { message: "x" }, 500); return true; } } });
    await c.go(); await c.inbox();
    const row = await c.page.locator(`[data-group-thread="${GRP}"]`).innerText();
    check("6a. an inbox that couldn't load doesn't call the group empty", !/say hi/i.test(row), row);
    await c.page.locator(`[data-group-thread="${GRP}"]`).click(); await wait(1300);
    const t = await c.body();
    check("6b. a chat that couldn't load says so", /Couldn't load messages/.test(t) && !/Say hi, or share/.test(t));
    down = false; await c.page.locator("[data-chat-error] button").click({ timeout: 1500 }).catch(() => {}); await wait(900);
    check("6c. and Try again loads it", /msg 3/.test(await c.body()) && !/Couldn't load/.test(await c.body()));
    await c.close();
  },
  async failedGroupsRead() {
    let fail = false, failed = 0;
    const c = await mk({ posts: many(1, 3), hook: async ({ u, m, r, json }) => { if (fail && /v1\/groups\?/.test(u)) { failed++; await json(r, { message: "x" }, 500); return true; } } });
    await c.go(); await c.open(); await wait(31000); fail = true;   // past the 30s foreground throttle
    await c.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await until(() => failed > 0, 5000); await wait(1500);
    check("7a. [control] the refresh really asked for groups and failed", failed > 0);
    check("7b. one failed groups read doesn't close the chat", /msg 3/.test(await c.body()) && await c.box.count() === 1, (await c.body()).slice(-120));
    await c.close();
  },
  async blockedPerson() {
    const c = await mk({ blk: true, readState: [{ user_id: BLK, last_read_at: new Date(Date.now() + 1e6).toISOString() }],
      posts: [post(1, { user_id: BLK, caption: "SECRET INSULT" }), post(2, { caption: "ha", reply_to: pid(1) }), post(3, { user_id: ME, caption: "mine", reactions: { [BLK]: "🔥" } })] });
    await c.go(); await c.open(); const t = await c.body();
    check("8a. [control] the reply is shown", /\bha\b/.test(t));
    check("8b. a quote of someone I blocked is hidden", !/SECRET INSULT/.test(t));
    check("8c. they aren't named in Seen by", !/Seen by/.test(t));
    check("8d. their reactions aren't counted", await c.page.locator("[data-reaction-chip]").count() === 0);
    await c.close();
  },
  async failedSend() {
    let block = true, tries = 0;
    const c = await mk({ posts: many(1, 3), hook: async ({ u, m, r, json }) => { if (block && m === "POST" && /v1\/group_posts/.test(u)) { tries++; await wait(1200); await json(r, { message: "x" }, 500); return true; } } });
    await c.go(); await c.open();
    await c.box.fill("first"); await c.sendBtn.click(); await c.box.fill("second one"); await wait(2200);
    check("9a. [control] the send failed", tries === 1);
    check("9b. a failed send keeps what I'm typing now", (await c.box.inputValue()) === "second one", await c.box.inputValue());
    check("9c. and keeps the failed message with a way to resend", await c.page.locator("[data-failed-msg]").count() === 1 && /first/.test(await c.page.locator("[data-failed-msg]").innerText().catch(() => "")));
    await c.page.locator('button[aria-label="Back"]').last().click(); await wait(500);
    await c.page.locator(`[data-group-thread="${GRP}"]`).click(); await wait(1200);
    check("9d. leaving the chat doesn't lose it", await c.page.locator("[data-failed-msg]").count() === 1);
    block = false; await c.page.locator("[data-retry-send]").click({ timeout: 1500 }).catch(() => {}); await wait(900);
    check("9e. Try again sends it once", c.S.posts.filter(p => p.caption === "first").length === 1 && await c.page.locator("[data-failed-msg]").count() === 0);
    await c.close();
  },
  async landedAnyway() {
    let lost = true;
    const c = await mk({ posts: many(1, 3), hook: async ({ u, m, body, r, json }) => {
      if (lost && m === "POST" && /v1\/group_posts/.test(u)) { c.S.posts.push({ reactions: {}, ...body(), created_at: new Date().toISOString() }); await r.abort("failed"); return true; }
      if (lost && /v1\/group_posts/.test(u)) { await r.abort("failed"); return true; }
    } });
    lost = false; await c.go(); await c.open(); lost = true;
    await c.box.fill("got there"); await c.sendBtn.click(); await wait(900);
    check("9f. [control] with no answer at all it reads as not sent", await c.page.locator("[data-failed-msg]").count() === 1);
    lost = false; await wait(5000);
    check("9g. once it turns out to have arrived, only the message is shown", await c.page.locator("[data-failed-msg]").count() === 0 && await c.page.locator("[data-bubble]", { hasText: "got there" }).count() === 1);
    await c.close();
  },
  async olderPageFails() {
    let asked = 0;
    const c = await mk({ posts: many(1, 260), hook: async ({ u, r, json }) => { if (/created_at=lte/.test(u)) { asked++; await json(r, { message: "x" }, 500); return true; } } });
    await c.go(); await c.open();
    for (let i = 0; i < 12; i++) { await c.scrollTo(i % 2 ? 0 : 40); await wait(120); }
    check("3k. a failed older page isn't retried on every scroll", asked === 1, `asked=${asked}`);
    await c.close();
  },
  async a11y() {
    const c = await mk({ posts: many(1, 2) });
    await c.go(); await c.open();
    const b = c.page.getByRole("button", { name: /Actions for Pally Pal's message: msg 1/ });
    check("10a. message actions are reachable without a long press", await b.count() === 1);
    await b.focus({ timeout: 1000 }).catch(() => {}); await c.page.keyboard.press("Enter"); await wait(500);
    check("10b. and open the same menu", await c.page.locator("[data-msg-actions]").count() === 1);
    await c.close();
  },
  async expiredToken() {
    const c = await mk({ posts: many(1, 3) });
    await c.go(); await c.open();
    c.S.expired = "Bearer tok"; c.S.newTok = "fresh"; const from = c.S.log.length;
    await wait(9000);
    const n = c.S.log.slice(from).filter(l => l[0] === "AUTH" && /refresh/.test(l[1])).length;
    check("11a. an expired token is refreshed once, not on every poll", n === 1, `refreshes=${n}`);
    c.S.posts.push(post(50, { caption: "after refresh" }));
    check("11b. and the chat keeps updating", !!(await until(async () => /after refresh/.test(await c.body()))));
    c.S.expired = "Bearer fresh"; c.S.newTok = "third";
    const PNG = await c.page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } });
    await c.page.setInputFiles('input[type="file"]', { name: "p.png", mimeType: "image/png", buffer: PNG }); await wait(500);
    check("11c. [control] the photo is attached", await c.page.locator('img[alt="Photo to send"]').count() === 1);
    await c.sendBtn.click(); await until(() => c.S.posts.some(p => p.type === "photo"), 4000);
    check("11d. a photo still sends when the token has expired", c.S.posts.some(p => p.type === "photo" && p.image_url), JSON.stringify(c.S.log.slice(-14)).slice(0, 1800));
    await c.close();
  },
  async workoutCards() {
    const w = { name: "Mixed", unit: "kg", duration: 92000, volume: 1000, exercises: [{ name: "Treadmill Run", sets: [{ w: 15, r: 1.2 }] }, { name: "Plank", sets: [{ w: 0, r: 60 }] }, { name: "Barbell Bench Press", sets: [{ w: 100, r: 5 }] }] };
    const c = await mk({ posts: [post(1, { type: "workout", caption: "", workout: w }), post(2, { type: "workout", caption: "", workout: { ...w, unit: undefined, duration: 1800, exercises: [{ name: "Barbell Row", sets: [{ w: 135, r: 8 }] }] } })] });
    await c.go(); await c.open(); const t = await c.page.locator("[data-group-workout]").first().innerText().catch(() => "");
    check("12a. cardio reads as minutes and distance", /15 min · 1\.2 km/.test(t), t.replace(/\s+/g, " "));
    check("12b. a hold reads as seconds", /60s/.test(t) && !/60 reps/.test(t));
    check("12c. a timer left running isn't shown as a duration", !/1533m/.test(t));
    check("12d. kilos are shown in my pounds", /220(\.\d)?×5/.test(t), t.replace(/\s+/g, " "));
    check("12e. an older card without a unit shows its numbers unchanged", /135×8/.test(await c.page.locator("[data-group-workout]").nth(1).innerText()));
    await c.close();
  },
  async quoteFurtherBack() {
    const c = await mk({ posts: [...many(1, 230), post(231, { caption: "answering", reply_to: pid(2) })] });
    await c.go(); await c.open(); await wait(700);
    check("13. a reply to a message further back still shows what it answers", /msg 2\b/.test(await c.page.locator(`[data-group-msg="${pid(231)}"] [data-reply-quote]`).innerText().catch(() => "")));
    await c.close();
  },
  async races() {
    let holdNext = false, held = 0;
    const c = await mk({ posts: many(1, 3), hook: async ({ u, m, r, json }) => {
      if (isPoll(u, m) && holdNext) { holdNext = false; held++; const snap = c.S.posts.slice().reverse(); await wait(5500); await json(r, snap); return true; }
      if (m === "POST" && /v1\/group_posts/.test(u)) { const b = JSON.parse(r.request().postData()); const row = { reactions: {}, ...b, created_at: new Date().toISOString() }; c.S.posts.push(row); await wait(5000); await json(r, [row], 201); return true; }
    } });
    await c.go(); await c.open(); holdNext = true; await until(() => held, 6000);
    await wait(300); c.S.posts.push(post(60, { caption: "newer" }));
    let shown = false, vanished = false; const end = Date.now() + 8000;
    while (Date.now() < end) { const has = /newer/.test(await c.body()); if (has) shown = true; else if (shown) vanished = true; await wait(80); }
    check("14. a slow old answer can't undo a newer one", shown && !vanished, JSON.stringify({ shown, vanished }));
    await c.box.fill("just once"); await c.sendBtn.click();
    let most = 0; const e2 = Date.now() + 6000;
    while (Date.now() < e2) { most = Math.max(most, await c.page.locator("[data-bubble]", { hasText: "just once" }).count()); await wait(80); }
    check("15. my message never shows twice while it sends", most === 1, `most=${most}`);
    await c.close();
  },
  async readMarks() {
    let failRead = true, reads = 0;
    const c = await mk({ posts: many(1, 3), hook: async ({ u, r, json }) => { if (/rpc\/mark_group_read/.test(u)) { reads++; if (failRead) { await json(r, { message: "x" }, 500); return true; } } } });
    await c.go(); await c.open(); await wait(4600);
    check("17. a failed 'read' is tried again", reads >= 2, `reads=${reads}`);
    failRead = false; await wait(4500);
    await c.page.evaluate(() => { Object.defineProperty(document, "visibilityState", { get: () => window.__vis || "visible", configurable: true }); window.__vis = "hidden"; });
    const r0 = reads; c.S.posts.push(post(70, { caption: "unseen" })); await wait(5000);
    check("18a. with the app hidden, new messages aren't marked read", reads === r0, `${r0}->${reads}`);
    await c.page.evaluate(() => { window.__vis = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    check("18b. coming back loads and marks them", !!(await until(async () => reads > r0 && /unseen/.test(await c.body()), 3000)));
    await c.close();
  },
};
const only = process.env.ONLY?.split(",");
const names = Object.keys(scenarios).filter(n => !only || only.includes(n));
// Four at a time: enough to finish quickly without starving each page's timers.
const queue = names.slice(); let ran = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const n = queue.shift(); try { await scenarios[n](); ran++; } catch (e) { fails++; console.log(`FAIL [${n}] stopped — ${String(e.message).split("\n")[0]}`); } } }));
check(`every scenario ran to the end (${names.length})`, ran === names.length, `ran=${ran}`);
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

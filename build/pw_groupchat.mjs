// GROUP CHATS LIVE IN MESSAGES AND WORK LIKE INSTAGRAM/SNAPCHAT GROUPS (Mo, Dec 20 2026).
//
// What this asserts, against a STATEFUL stub that returns only what the client actually wrote:
//  1. the Messages inbox lists the group beside the DMs, with its unread count from group_inbox()
//  2. opening it renders the history as chat bubbles (text, workout card, photo slot)
//  3. sending a message POSTs a group_posts row (the write, not the bubble) and it survives a
//     reload of the thread
//  4. long-press → react goes through the atomic react_group_post RPC, not a whole-map PATCH
//  5. Reply sends reply_to and the new bubble quotes the original
//  6. "Add people" lists ONLY people I follow (not followers, not blocked) and PATCHes member_ids
//  7. mute writes group_member_state, Leave goes through the leave_group RPC
//  8. New group (compose → New group) POSTs a group with the picked followee
//  9. the Discover "Groups" tile opens Messages
import { chromium } from "playwright-core";

const ME  = "11111111-1111-4111-8111-111111111111";
const PAL = "22222222-2222-4222-8222-222222222222"; // I follow them, in the group
const NEW = "33333333-3333-4333-8333-333333333333"; // I follow them, NOT in the group
const STR = "44444444-4444-4444-8444-444444444444"; // follows me, I do NOT follow back
const ONE = "44444444-4444-4444-8444-444444444445"; // I follow them, they do NOT follow me back
const BLK = "55555555-5555-4555-8555-555555555555"; // I follow them AND blocked them
const GRP = "66666666-6666-4666-8666-666666666666";
const P1  = "77777777-7777-4777-8777-777777777771";
const P2  = "77777777-7777-4777-8777-777777777772";
const OTHER_ADDED = "88888888-8888-4888-8888-000000000099";
const G2  = "66666666-6666-4666-8666-666666666662"; // a group I was JUST added to: in group_inbox, not in /groups yet

const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 428, height: 926 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 200)); });

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
// Server state. The thread GET replays exactly this.
const posts = [
  { id: P1, group_id: GRP, user_id: PAL, type: "text", caption: "Who's lifting at 6?", image_url: null, workout: null, reactions: {}, reply_to: null, created_at: ago(30) },
  { id: P2, group_id: GRP, user_id: PAL, type: "workout", caption: "", image_url: null, reactions: {}, reply_to: null, created_at: ago(20),
    workout: { name: "Leg Day", duration: 3600, volume: 12000, exercises: [{ name: "Back Squat", isPR: true, sets: [{ w: 225, r: 5 }] }] } },
];
let group = { id: GRP, name: "Gym Crew", description: "", icon: "🏋️", created_by: ME, member_ids: [ME, PAL], created_at: ago(1000) };
const rpcCalls = [];
const groupPatches = [];
const stateWrites = [];
const groupCreates = [];
let dropG2 = false;
const P3 = "77777777-7777-4777-8777-777777777773", P4 = "77777777-7777-4777-8777-777777777774";

await page.addInitScript((ids) => {
  const [me, pal, nw, str, blk, grp] = ids;
  localStorage.setItem("seshd_v1", JSON.stringify({
    currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {},
    prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo", name: "Mo" },
    blockedUsers: [blk], groups: [{ id: grp, name: "Gym Crew", members: [me, pal], createdBy: me }], users: [],
  }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "tok", refresh_token: "ref", user: { id: me, email: "mo@example.com" } }));
  localStorage.setItem("seshd_onboarded", "1");
  localStorage.setItem("seshd_custom_merge_v1", "1");
}, [ME, PAL, NEW, STR, BLK, GRP]);

const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
await page.route("**/auth/v1/**", r => json(r, { access_token: "tok", refresh_token: "ref", user: { id: ME, email: "mo@example.com" } }));
await page.route("**/rest/v1/**", async r => {
  const req = r.request(), u = req.url(), m = req.method();
  const body = () => JSON.parse(req.postData() || "{}");
  if (/\/rpc\/group_inbox/.test(u)) {
    const others = posts.filter(p => p.user_id !== ME && p.created_at > ago(25));
    const last = posts[posts.length - 1];
    const rows = group.member_ids.includes(ME) ? [{ group_id: GRP, name: group.name, description: group.description, created_by: group.created_by,
      member_ids: group.member_ids, last_id: last.id, last_user_id: last.user_id, last_type: last.type,
      last_caption: last.caption, last_at: last.created_at, unread: others.length, muted: false }] : [];
    // A group created during the run is a real server row, so the inbox returns it too.
    for (const c of groupCreates) rows.push({ group_id: "99999999-9999-4999-8999-999999999999", name: c.name, description: "", created_by: c.created_by,
      member_ids: c.member_ids, last_id: null, last_user_id: null, last_type: null, last_caption: null, last_at: null, unread: 0, muted: false });
    if (!dropG2) rows.push({ group_id: G2, name: "Brand New Crew", description: "", created_by: PAL, member_ids: [PAL, ME],
      last_id: null, last_user_id: null, last_type: null, last_caption: null, last_at: null, unread: 0, muted: false });
    return json(r, rows);
  }
  if (/\/rpc\/mark_group_read/.test(u)) { rpcCalls.push(["read", body()]); return json(r, null); }
  if (/\/rpc\/add_group_members/.test(u)) {
    const b2 = body(); rpcCalls.push(["add", b2]);
    // The server's row has someone the phone never heard of (added by another member meanwhile).
    group = { ...group, member_ids: [...new Set([...group.member_ids, OTHER_ADDED, ...b2.p_ids])] };
    return json(r, group.member_ids);
  }
  if (/\/rpc\/group_read_state/.test(u)) return json(r, [{ user_id: PAL, last_read_at: new Date(Date.now() + 1000).toISOString() }]);
  if (/\/rpc\/react_group_post/.test(u)) {
    const b2 = body(); rpcCalls.push(["react", b2]);
    const p = posts.find(x => x.id === b2.p_post);
    if (Array.isArray(p.reactions)) { p.reactions = [...p.reactions, { [ME]: b2.p_emoji }]; return json(r, p.reactions); }
    if (b2.p_emoji) p.reactions = { ...p.reactions, [ME]: b2.p_emoji }; else { const n = { ...p.reactions }; delete n[ME]; p.reactions = n; }
    return json(r, p.reactions);
  }
  if (/\/rpc\/leave_group/.test(u)) { rpcCalls.push(["leave", body()]); group = { ...group, member_ids: group.member_ids.filter(x => x !== ME) }; return json(r, "left"); }
  if (/\/rest\/v1\/group_posts/.test(u) && m === "POST") {
    const row = { id: "88888888-8888-4888-8888-" + String(posts.length).padStart(12, "0"), reactions: {}, reply_to: null, image_url: null, workout: null, ...body(), created_at: new Date().toISOString() };
    posts.push(row);
    return json(r, [row], 201);
  }
  if (/\/rest\/v1\/group_posts\?group_id=eq\./.test(u) && m === "GET") return json(r, posts.slice().reverse());
  if (/\/rest\/v1\/group_member_state/.test(u)) { if (m !== "GET") stateWrites.push(body()); return json(r, m === "GET" ? [] : []); }
  if (/\/rest\/v1\/groups\?id=eq\./.test(u) && m === "PATCH") {
    const b2 = body(); groupPatches.push(b2);
    if (b2.member_ids) group = { ...group, member_ids: b2.member_ids };
    if (b2.name) group = { ...group, name: b2.name };
    return json(r, [group]);
  }
  if (/\/rest\/v1\/groups/.test(u) && m === "POST") {
    const b2 = body(); groupCreates.push(b2);
    return json(r, [{ ...b2, id: "99999999-9999-4999-8999-999999999999" }], 201);
  }
  if (/\/rest\/v1\/groups/.test(u) && m === "GET") return json(r, group.member_ids.includes(ME) ? [group] : []);
  if (/\/rest\/v1\/messages/.test(u)) return json(r, []);
  if (/\/rest\/v1\/blocked_users/.test(u) && m === "GET") return json(r, [{ blocked_id: BLK }]);
  if (/\/rest\/v1\/follows/.test(u) && m === "GET") return json(r, [
    { follower_id: ME, following_id: PAL, status: "accepted" },
    { follower_id: ME, following_id: NEW, status: "accepted" },
    { follower_id: ME, following_id: BLK, status: "accepted" },
    { follower_id: STR, following_id: ME, status: "accepted" },
    // Mutual follows are what make someone addable (Dec 20 2026). NEW, PAL and BLK follow back;
    // ONE is someone I follow who does NOT follow me back — never offered.
    { follower_id: NEW, following_id: ME, status: "accepted" },
    { follower_id: PAL, following_id: ME, status: "accepted" },
    { follower_id: BLK, following_id: ME, status: "accepted" },
    { follower_id: ME, following_id: ONE, status: "accepted" },
  ]);
  if (/public_profiles/.test(u)) return json(r, [
    { id: ME, username: "momo", name: "Mo", is_public: true },
    { id: PAL, username: "pally", name: "Pally Pal", is_public: true },
    { id: NEW, username: "newbie", name: "Newbie Lifter", is_public: true },
    { id: STR, username: "strang", name: "Strang", is_public: true },
    { id: ONE, username: "oneway", name: "Oneway Olly", is_public: true },
    { id: BLK, username: "blocky", name: "Blocky", is_public: true },
  ]);
  if (/\/rest\/v1\/profiles/.test(u)) return json(r, [{ id: ME, username: "momo", name: "Mo", unit: "lbs", is_public: true, seen_onboarding: true, theme: "dark" }]);
  return json(r, []);
});

const base = `http://127.0.0.1:${process.env.PORT || 8199}/`;
const boot = async () => {
  await page.goto(base, { waitUntil: "load", timeout: 20000 });
  await page.waitForFunction(() => !/Setting up your account/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1800);
};
const text = (sel = "body") => page.evaluate(s => (document.querySelector(s)?.innerText || "").replace(/\s+/g, " "), sel);
await boot();

// ── 1. inbox ───────────────────────────────────────────────────────────────
await page.locator('[aria-label="Messages"]').first().click({ force: true });
await page.waitForTimeout(1200);
const row = page.locator(`[data-group-thread="${GRP}"]`);
check("1a. the group is listed in Messages", await row.count() === 1);
const rowText = await row.innerText().catch(() => "");
check("1b. its row names the group and previews the last message", /Gym Crew/.test(rowText) && /Shared a workout/.test(rowText), rowText);
check("1c. it carries the unread count from group_inbox", (await row.locator("[data-group-unread]").innerText().catch(() => "")).trim() === "1");
check("1d. a group I was just added to (in group_inbox, not yet in /groups) is listed too", await page.locator(`[data-group-thread="${G2}"]`).count() === 1);

// ── 2. open → bubbles ──────────────────────────────────────────────────────
await row.click();
await page.waitForTimeout(1500);
const thread = await text();
check("2a. the history renders as messages", /Who's lifting at 6\?/.test(thread), thread.slice(0, 200));
check("2b. a shared workout renders as a card in the chat", await page.locator("[data-group-workout]").count() === 1 && /Leg Day/.test(thread));
check("2c. the author's name labels their messages", /Pally Pal/.test(thread));
check("2d. opening the chat marks it read through mark_group_read (server clock)", rpcCalls.some(c => c[0] === "read" && c[1].p_group === GRP));

// ── 3. send ────────────────────────────────────────────────────────────────
const input = page.locator('input[aria-label="Message"]');
await input.fill("I'm in");
await page.locator('button[aria-label="Send"]').click();
await page.waitForTimeout(900);
const sentRow = posts.find(p => p.caption === "I'm in");
check("3a. Send POSTs a group_posts row", !!sentRow && sentRow.user_id === ME && sentRow.group_id === GRP);
await page.waitForTimeout(4500); // one poll cycle: the bubble must come back from the server copy
check("3b. the message is still there after the thread re-fetches", /I'm in/.test(await text()));
check("3c. under my last message it says who has seen it", /Seen by Pally/.test(await text()), await page.locator("[data-seen-line]").innerText().catch(() => "(none)"));

// ── 4. long-press → react ─────────────────────────────────────────────────
const firstBubble = page.locator(`[data-group-msg="${P1}"] [data-bubble]`);
await firstBubble.dispatchEvent("contextmenu");
await page.waitForTimeout(500);
check("4a. long-press opens the message actions", await page.locator("[data-msg-actions]").count() === 1);
await page.locator('[data-react="💪"]').click();
await page.waitForTimeout(700);
const reactCall = rpcCalls.find(c => c[0] === "react");
check("4b. the reaction goes through react_group_post (atomic), not a whole-map PATCH",
  !!reactCall && reactCall[1].p_post === P1 && reactCall[1].p_emoji === "💪");
check("4c. the reaction chip shows on the bubble", await page.locator(`[data-group-msg="${P1}"] [data-reaction-chip="💪"]`).count() === 1);

// ── 5. reply ──────────────────────────────────────────────────────────────
await firstBubble.dispatchEvent("contextmenu");
await page.waitForTimeout(500);
await page.locator("[data-msg-actions] button", { hasText: /^Reply$/ }).click();
await page.waitForTimeout(400);
check("5a. Reply shows a 'Replying to' banner", /Replying to Pally/.test(await text()));
await input.fill("6 works");
await page.locator('button[aria-label="Send"]').click();
await page.waitForTimeout(900);
const replyRow = posts.find(p => p.caption === "6 works");
check("5b. the reply is sent with reply_to", replyRow?.reply_to === P1, JSON.stringify(replyRow));
const quote = await page.locator(`[data-group-msg="${replyRow?.id}"] [data-reply-quote]`).innerText().catch(() => "");
check("5c. the reply bubble quotes the original", /Who's lifting/.test(quote), quote);

// ── 6. add people ─────────────────────────────────────────────────────────
await page.locator("[data-group-header]").click();
await page.waitForTimeout(700);
check("6a. tapping the header opens group info", await page.locator("[data-group-info]").count() === 1);
await page.locator("[data-add-people-btn]").click();
await page.waitForTimeout(500);
const pick = await text("[data-add-people]");
check("6b. someone I follow who isn't in the group is offered", /Newbie Lifter/.test(pick), pick);
check("6c. a follower I don't follow back is NOT offered", !/Strang/.test(pick), pick);
check("6c2. someone I follow who doesn't follow me back is NOT offered", !/Oneway/.test(pick), pick);
check("6d. someone I blocked is NOT offered", !/Blocky/.test(pick), pick);
check("6e. a current member is NOT offered again", !/Pally Pal/.test(pick), pick);
await page.locator('[data-person="newbie"]').click();
await page.locator("[data-add-confirm]").click();
await page.waitForTimeout(800);
const addCall = rpcCalls.find(c => c[0] === "add");
check("6f. adding sends ONLY the new person to add_group_members", !!addCall && JSON.stringify(addCall[1].p_ids) === JSON.stringify([NEW]), JSON.stringify(addCall));
check("6g. it never PATCHes a whole member list from the phone's copy", !groupPatches.some(p => Array.isArray(p.member_ids)), JSON.stringify(groupPatches));
const memberLine = await text("[data-group-info]");
check("6h. the member list now reflects the SERVER's row (4 members incl. one added elsewhere)", /4 MEMBERS/.test(memberLine), memberLine.slice(0, 120));

// ── 7. mute + leave ───────────────────────────────────────────────────────
await page.locator('[role="switch"][aria-label="Mute notifications"]').click();
await page.waitForTimeout(600);
check("7a. Mute writes group_member_state muted=true", stateWrites.some(w => w.muted === true && w.group_id === GRP));
await page.locator("[data-leave-group]").click();
await page.waitForTimeout(500);
await page.getByRole("button", { name: /^Leave$/ }).last().click();
await page.waitForTimeout(1200);
check("7b. Leave goes through the leave_group RPC", rpcCalls.some(c => c[0] === "leave" && c[1].p_group === GRP));
check("7c. after leaving, the chat closes and the group is gone from the inbox", await page.locator(`[data-group-thread="${GRP}"]`).count() === 0 && await page.locator("[data-group-info]").count() === 0);

// ── 8. new group ──────────────────────────────────────────────────────────
await page.locator('button[aria-label="New message"]').click();
await page.waitForTimeout(400);
await page.locator("[data-new-group-row]").click();
await page.waitForTimeout(400);
const ng = await text("[data-new-group]");
check("8a. New group offers only mutual follows", /Newbie Lifter/.test(ng) && !/Strang/.test(ng) && !/Blocky/.test(ng) && !/Oneway/.test(ng), ng);
await page.locator('[data-new-group] [data-person="newbie"]').click();
await page.locator("[data-create-group]").click();
await page.waitForTimeout(1200);
const created = groupCreates[0];
check("8b. Create POSTs a group with me and the picked person", !!created && created.member_ids.includes(ME) && created.member_ids.includes(NEW) && created.created_by === ME, JSON.stringify(created));
check("8c. the default name comes from the members", created?.name === "Newbie", created?.name);
check("8d. creating opens the new group's chat", await page.locator("[data-group-header]").count() === 1);

// ── 9. Discover tile → Messages ───────────────────────────────────────────
await boot();
await page.locator('[aria-label="Discover"]').first().click({ force: true });
await page.waitForTimeout(1000);
await page.locator("[data-groups-tile]").click();
await page.waitForTimeout(900);
check("9. the Discover Groups tile opens Messages", /MESSAGES/i.test(await text()) && await page.locator('button[aria-label="New message"]').count() === 1);

// ── 10. audit fixes (Dec 21) ───────────────────────────────────────────────
group = { ...group, member_ids: [ME, PAL] };
posts.push(
  { id: P3, group_id: GRP, user_id: ME, type: "workout", caption: "", image_url: null, reactions: {}, reply_to: null, created_at: ago(2),
    workout: { name: "Push Day", duration: 3000, volume: 9000, hrSummary: { avg: 142, peak: 171 }, exercises: [{ name: "Bench Press", isPR: true, sets: [{ w: 185, r: 5 }] }] } },
  { id: P4, group_id: GRP, user_id: PAL, type: "text", caption: "Legacy row", image_url: null, workout: null, reactions: [], reply_to: null, created_at: ago(1) });
for (const theme of ["midnight", "dark"]) {
  await page.addInitScript((t) => { try { const s = JSON.parse(localStorage.getItem("seshd_v1")); s.theme = t; localStorage.setItem("seshd_v1", JSON.stringify(s)); } catch (e) {} }, theme);
  await boot();
  await page.locator('[aria-label="Messages"]').first().click({ force: true });
  await page.waitForTimeout(1200);
  await page.locator(`[data-group-thread="${GRP}"]`).click();
  await page.waitForTimeout(1500);
  const worst = await page.evaluate((pid) => {
    const card = document.querySelector(`[data-group-msg="${pid}"] [data-group-workout]`);
    if (!card) return null;
    const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const v = rgb(c); if (v.length >= 3 && (v[3] === undefined || v[3] > 0.5)) return v; } return [0, 0, 0]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    let min = 99, what = "";
    for (const el of card.querySelectorAll("*")) {
      const isText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const isIcon = el.tagName.toLowerCase() === "svg";
      if (!isText && !isIcon) continue;
      const col = isIcon ? (el.getAttribute("stroke") && el.getAttribute("stroke") !== "currentColor" ? getComputedStyle(el).stroke : getComputedStyle(el).color) : getComputedStyle(el).color;
      const v = rgb(col); if (v.length < 3) continue;
      const op = Number(getComputedStyle(el).opacity) || 1;
      const r = ratio(v, bgOf(el)) * (op < 1 ? 1 : 1);
      const need = isIcon ? 3 : 4.5;
      if (r / need < min) { min = r / need; what = (isIcon ? "icon " : "text '" + el.textContent.trim().slice(0, 12) + "' ") + r.toFixed(2); }
    }
    return { min, what };
  }, P3);
  check(`10a[${theme}]. my own workout card's numbers and trophy clear contrast on my bubble`, !!worst && worst.min >= 1, JSON.stringify(worst));
}
await page.locator(`[data-group-msg="${P4}"] [data-bubble]`).dispatchEvent("contextmenu");
await page.waitForTimeout(500);
await page.locator('[data-react="🔥"]').click();
await page.waitForTimeout(800);
check("10b. reacting to a legacy row whose reactions is an array still shows the reaction", await page.locator(`[data-group-msg="${P4}"] [data-reaction-chip="🔥"]`).count() === 1);
// Removed from G2 elsewhere: the inbox stops returning it; the store must drop it too.
const hadG2 = await page.evaluate((g2) => (JSON.parse(localStorage.getItem("seshd_v1")).groups || []).some(x => x.id === g2), G2);
dropG2 = true;
// The group chat's own ‹ (the Messages screen underneath has a Back of its own, earlier in the DOM).
await page.locator('button[aria-label="Back"]').last().click();
await page.waitForTimeout(2500);
const stillG2 = await page.evaluate((g2) => (JSON.parse(localStorage.getItem("seshd_v1")).groups || []).some(x => x.id === g2), G2);
check("10c. a group the inbox no longer returns (removed/deleted) leaves the store", hadG2 && !stillG2, JSON.stringify({ hadG2, stillG2 }));

await b.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

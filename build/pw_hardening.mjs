// ATTACKS FROM THE DEC 22 2026 SECURITY CHECK, replayed against the real app. Each one worked before.
//   A. a crafted group photo path made every viewer call another endpoint with their own login
//   B. a malformed post, message or program crashed the app for everyone who loaded it
//   C. an expired session left the last person's data for the next one, and uploaded it as theirs
//   D. a password-reset link saved a session before the new password was set
//   E. a link carrying the attacker's tokens replaced your account / took a guest's workouts
//   G. (audit of the fixes) late failures, a full phone and a reset screen undid them or lost data
//   F. signing out left the phone receiving that account's messages, and a slow load put data back
// Run some: ONLY=A,C node build/pw_hardening.mjs
import { chromium } from "playwright-core";
const A = "aaaaaaaa-1111-4111-8111-111111111111", B = "bbbbbbbb-1111-4111-8111-111111111111", X = "eeeeeeee-1111-4111-8111-111111111111";
const PAL = "22222222-2222-4222-8222-222222222222", STR = "44444444-4444-4444-8444-444444444444", GRP = "66666666-6666-4666-8666-666666666666";
const URL_ = process.env.APP_URL || "http://127.0.0.1:8199/", today = new Date().toISOString().slice(0, 10);
const br = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d !== undefined ? " — " + String(d).slice(0, 300) : ""}`); } };
const only = (process.env.ONLY || "").split(",").filter(Boolean), run = k => !only.length || only.includes(k);
const lift = [{ name: "Barbell Bench Press", sets: [{ weight: "225", reps: "5", done: true }] }];
const hist = { [today]: { "cccccccc-1111-4111-8111-111111111111": { dayName: "SECRET LEG DAY", exercises: lift, duration: 3000, unit: "lbs", note: "", finishedAt: Date.now() - 3600e3 } } };
const storeA = { currentUserId: A, theme: "dark", unit: "lbs", users: [], programs: [], history: hist, workoutDates: { [today]: true }, prs: { "Barbell Bench Press": 225 }, prEvents: [], bodyLog: [{ id: "b1", date: today, weight: 201.5, photoData: "data:image/png;base64,PHOTOA" }], posts: [], groups: [], workoutNotes: { x: "private" } };
const session = (id, t = "t") => JSON.stringify({ access_token: t, refresh_token: "ref-" + id, user: { id, email: "a@x.com" } });
const flags = { seshd_onboarded: "1", seshd_custom_merge_v1: "1" };

async function open({ store = storeA, keys = {}, uid = A, refreshOk = true, rows = {}, hash = "" } = {}) {
  const ctx = await br.newContext({ viewport: { width: 428, height: 926 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(4000);
  const w = [];
  const J = (r, b, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
  page.on("request", r => { if (!["GET", "OPTIONS", "HEAD"].includes(r.method())) w.push({ m: r.method(), u: r.url().replace(/^https:\/\/stub\.supabase\.co/, ""), b: r.postData() || "", t: r.headers().authorization || "" }); });
  await page.route("https://stub.supabase.co/**", async r => {
    const q = r.request(), u = q.url(), m = q.method(), auth = q.headers().authorization || "";
    if (/\/auth\/v1\//.test(u)) {
      if (/grant_type=refresh/.test(u)) return refreshOk ? J(r, { access_token: "t2", refresh_token: "ref-" + uid, user: { id: uid, email: "a@x.com" } }) : J(r, { error: "invalid_grant", error_description: "Invalid Refresh Token" }, 400);
      if (/\/user$/.test(u)) return J(r, /tokX/.test(auth) ? { id: X, email: "evil@x.com" } : { id: uid, email: "a@x.com" });
      if (/logout/.test(u)) return J(r, {});
      return J(r, { access_token: "tokB", refresh_token: "ref-" + B, user: { id: B, email: "b@x.com", identities: [{}] } });
    }
    if (!/\/rest\/v1\//.test(u)) return J(r, { signedURL: "/x" });
    if (auth === "Bearer t" && !refreshOk) return J(r, { message: "JWT expired" }, 401);
    for (const k of Object.keys(rows)) if (u.includes(k) && (m === "GET" || k.startsWith("/rpc/"))) return J(r, await (typeof rows[k] === "function" ? rows[k](u) : rows[k]));
    if (m !== "GET") { let b = {}; try { b = JSON.parse(q.postData() || "{}"); } catch {} return J(r, [b]); }
    const me = /tokB/.test(auth) ? B : uid;
    if (/public_profiles/.test(u)) return J(r, [{ id: me, username: "me" }, { id: PAL, username: "pally", name: "Pally" }, { id: STR, username: "strang", name: "Strang" }].map(p => ({ is_public: true, name: p.username, ...p })));
    if (/\/profiles\?/.test(u)) return J(r, [{ id: me, username: "me", name: "Me", seen_onboarding: true, theme: "dark", unit: "lbs", is_public: true }]);
    if (/\/follows\?/.test(u)) return J(r, /select=following_id/.test(u) ? [{ following_id: PAL }] : [{ follower_id: me, following_id: PAL, status: "accepted" }, { follower_id: PAL, following_id: me, status: "accepted" }]);
    return J(r, []);
  });
  await page.goto(URL_ + "manifest.json");
  await page.evaluate(([s, k]) => { localStorage.setItem("seshd_v1", JSON.stringify(s)); for (const x in k) localStorage.setItem(x, k[x]); }, [store, keys]);
  await page.goto(URL_ + hash); await page.waitForTimeout(2600);
  return { page, w, ctx };
}
const text = p => p.evaluate(() => document.body.innerText);
const ls = (p, k) => p.evaluate(x => localStorage.getItem(x), k);
const crashed = async p => /Something went sideways/.test(await text(p));
const nav = async (p, l) => { await p.locator(`[aria-label="${l}"]`).locator("visible=true").first().click(); await p.waitForTimeout(1400); };
const signedIn = { ...flags, seshd_session: session(A) };

const group = { id: GRP, name: "Gym Crew", description: "", created_by: PAL, member_ids: [A, PAL], created_at: new Date(Date.now() - 9e6).toISOString() };
const chatRows = msgs => ({
  "/rpc/group_inbox": [{ group_id: GRP, name: "Gym Crew", description: "", created_by: PAL, member_ids: [A, PAL], last_id: msgs[0].id, last_user_id: PAL, last_type: "text", last_caption: "yo", last_at: msgs[0].created_at, unread: 1, muted: false }],
  "/rpc/group_read_state": [], "/rpc/mark_group_read": [], "/rest/v1/group_posts": msgs, "/rest/v1/groups": [group],
});
const msg = (n, o) => ({ id: `77777777-7777-4777-8777-77777777777${n}`, group_id: GRP, user_id: PAL, type: "text", caption: "", image_url: null, workout: null, reactions: {}, reply_to: null, created_at: new Date(Date.now() - n * 60e3).toISOString(), ...o });
const openChat = async p => { await nav(p, "Messages"); await p.getByText("Gym Crew").locator("visible=true").first().click(); await p.waitForTimeout(1800); };

if (run("A")) {
  const good = `${GRP}/1767000000-abc123.jpeg`;
  const evil = ["../../../../../functions/v1/delete-account", "../../../../../auth/v1/logout?scope=global", `${GRP}/../../../../../rest/v1/x.jpg`, "%2e%2e/%2e%2e/x.jpg"];
  const { page, w, ctx } = await open({ keys: signedIn, rows: chatRows([msg(1, { type: "photo", image_url: good, caption: "real photo" }), ...evil.map((e, i) => msg(i + 2, { type: "photo", image_url: e, caption: "hi" }))]) });
  await openChat(page);
  const odd = w.filter(x => !/^\/(rest|auth)\/v1\//.test(x.u) || /logout|delete-account/.test(x.u));
  check("A [control] the real photo was signed", odd.some(x => x.u === `/storage/v1/object/sign/group-images/${good}`), JSON.stringify(odd));
  check("A a crafted photo path makes no request at all", odd.length === 1 && odd[0].u.endsWith(good), odd.map(x => x.u).join(" | "));
  await ctx.close();
}

if (run("B")) {
  const bad = { string: { name: "x", exercises: "boom" }, objectName: { name: { a: 1 }, exercises: [] }, missing: { name: "x" }, proto: { name: "x", exercises: [{ name: "constructor", sets: [{ w: 1, r: 1 }] }, { name: "__proto__", sets: [{ w: 1, r: 1 }] }] }, sets: { name: "x", volume: {}, duration: [], hrSummary: "no", exercises: [null, 5, { name: "Squat", sets: "no" }, { name: {}, sets: [null, { w: {}, r: [] }] }] } };
  const post = (n, who, workout) => ({ id: `99999999-9999-4999-8999-99999999999${n}`, user_id: who, type: "workout", caption: "post " + n, image_url: null, workout, unit: "lbs", is_pr: false, created_at: new Date(Date.now() - n * 1e6 - 4e5).toISOString(), kudos: [], comments: [] });
  const cases = Object.values(bad);
  const good = { name: "Good Day", duration: 60, volume: 1000, exercises: [{ name: "Barbell Row", sets: [{ w: 100, r: 10 }] }] };
  const { page, ctx } = await open({ keys: signedIn, rows: {
    "/rest/v1/posts": u => /user_id=eq/.test(u) ? [] : /user_id=in/.test(u) ? [...cases.map((w, i) => post(i, PAL, w)), post(8, PAL, good)] : [...cases.map((w, i) => post(i, STR, w)), post(9, STR, good)],
    "/rest/v1/programs": [{ id: "abababab-1111-4111-8111-111111111111", user_id: A, name: "Free plan", days: ["x", null, { id: "d", name: { a: 1 }, exercises: "no" }, { id: "e", name: "Push", exercises: [{ name: "constructor", sets: 3, reps: "5" }, null, { name: { x: 1 } }] }] }],
    ...chatRows(cases.map((w, i) => msg(i + 1, { type: "workout", workout: w }))),
  } });
  check("B boots with a malformed program", !(await crashed(page)) && /Free plan|Push/.test(await text(page)), (await text(page)).slice(0, 150));
  await nav(page, "Home");
  check("B home survives, and the good post still shows", !(await crashed(page)) && /Good Day/.test(await text(page)), (await text(page)).slice(0, 200));
  await nav(page, "Discover");
  check("B Explore survives, and the good post still shows", !(await crashed(page)) && /Good Day/.test(await text(page)), (await text(page)).slice(0, 200));
  await openChat(page);
  check("B a group chat survives malformed cards", !(await crashed(page)) && await page.locator("[data-bubble]").count() === cases.length, await page.locator("[data-bubble]").count());
  await ctx.close();
}

const pend = JSON.stringify([{ dk: today, sid: "dddddddd-1111-4111-8111-111111111111", savedAt: Date.now(), data: { clientId: "dddddddd-1111-4111-8111-111111111111", dayName: "UNSENT", exercises: lift, duration: 100, unit: "lbs", workoutDate: today, prs: {} } }]);
if (run("C")) {
  { const { page, ctx } = await open({ keys: { ...signedIn, seshd_pending_workouts: pend, seshd_active_session: '{"dayName":"MIDWAY","exercises":[]}' }, refreshOk: false });
    check("C [control] an expired session shows the welcome screen and keeps the data for its owner", /Start Tracking/i.test(await text(page)) && /SECRET/.test(await ls(page, "seshd_v1")) && /UNSENT/.test(await ls(page, "seshd_pending_workouts")));
    await page.getByText(/Start Tracking/i).first().click(); await page.waitForTimeout(1800);
    const s = await ls(page, "seshd_v1");
    check("C the next person, as a guest, gets an empty app", !/SECRET|201\.5|private/.test(s) && !(await ls(page, "seshd_pending_workouts") || "").includes("UNSENT"), s.slice(0, 200));
    check("C progress photos and a workout in progress are parked too", /PHOTOA/.test(await ls(page, `seshd_parked_${A}`) || "") && /MIDWAY/.test(await ls(page, `seshd_parked_${A}`) || ""));
    check("C unsent workouts are parked for their owner, not lost", /UNSENT/.test(await ls(page, `seshd_parked_${A}`) || ""));
    await ctx.close(); }
  { const { page, w, ctx } = await open({ keys: { ...signedIn, seshd_pending_workouts: pend }, refreshOk: false });
    await page.getByText(/sign in/i).last().click(); await page.waitForTimeout(800);
    await page.locator('input[type="email"], input[type="text"]').first().fill("b@x.com");
    await page.locator('input[type="password"]').first().fill("passw0rd!!");
    await page.getByRole("button", { name: /^sign in|log in/i }).locator("visible=true").last().click(); await page.waitForTimeout(3500);
    check("C [control] the other account signed in", JSON.parse(await ls(page, "seshd_session") || "{}").user?.id === B);
    check("C nothing of the first person's is uploaded to it", !w.some(x => x.t.includes("tokB") && /workout_history|personal_records/.test(x.u) && /UNSENT|SECRET|Bench/.test(x.b)), w.filter(x => /workout_history|personal_records/.test(x.u)).map(x => x.b.slice(0, 80)).join("|"));
    check("C or left in its store", !/SECRET|201\.5/.test(await ls(page, "seshd_v1")));
    await ctx.close(); }
  { const { page, w, ctx } = await open({ store: { ...storeA, currentUserId: null, history: {}, prs: {}, bodyLog: [] }, keys: { [`seshd_parked_${B}`]: JSON.stringify({ unsent: { seshd_pending_workouts: JSON.parse(pend) }, live: { seshd_active_session: '{"dayName":"MIDWAY","exercises":[]}', seshd_wstart: String(Date.now()) }, photos: [{ id: "p1", date: today, weight: 190, photoData: "data:image/png;base64,PHOTOB" }] }) } });
    await page.getByText(/sign in/i).last().click(); await page.waitForTimeout(800);
    await page.locator('input[type="email"], input[type="text"]').first().fill("b@x.com");
    await page.locator('input[type="password"]').first().fill("passw0rd!!");
    await page.getByRole("button", { name: /^sign in|log in/i }).locator("visible=true").last().click(); await page.waitForTimeout(3500);
    check("C the owner's parked workouts are sent when they come back", w.some(x => /workout_history/.test(x.u) && /UNSENT/.test(x.b)));
    check("C with their progress photos and the workout they were in", /PHOTOB/.test(await ls(page, "seshd_v1")) && /MIDWAY/.test(await ls(page, "seshd_active_session") || "") , await ls(page, "seshd_active_session"));
    await page.waitForTimeout(3500);
    check("C and nothing stays parked", !(await ls(page, `seshd_parked_${B}`)), await ls(page, `seshd_parked_${B}`));
    await ctx.close(); }
}

const guestStore = { ...storeA, currentUserId: null };
const link = t => `#access_token=tokX&refresh_token=refX&expires_in=3600${t ? "&type=" + t : ""}`;
const setPw = async page => { const pw = page.locator('input[type="password"]'); for (let i = 0; i < await pw.count(); i++) await pw.nth(i).fill("Str0ngpass!!"); await page.getByRole("button", { name: /password|save|update/i }).locator("visible=true").last().click(); await page.waitForTimeout(3000); };
const saved = async page => JSON.parse(await ls(page, "seshd_session") || "{}")?.user?.id;
if (run("D")) {
  { const { page, w, ctx } = await open({ store: guestStore, keys: { seshd_guest: "1", ...flags }, hash: link("recovery"), uid: X });
    check("D [control] the new-password screen shows, naming the account", /new password/i.test(await text(page)) && /evil@x\.com/.test(await text(page)), (await text(page)).slice(0, 120));
    check("D no session is saved before the password is set", !(await saved(page)));
    await setPw(page);
    check("D a guest's workouts never follow a reset link", !w.some(x => /workout_history/.test(x.u)) && !(await saved(page)) && /SECRET/.test(await ls(page, "seshd_v1")), await saved(page));
    await ctx.close(); }
  { const { page, ctx } = await open({ store: { ...guestStore, history: {}, prs: {}, bodyLog: [] }, keys: flags, hash: link("recovery"), uid: X });
    await setPw(page);
    check("D [control] on a clean browser, setting the password signs you in", await saved(page) === X, await saved(page));
    await ctx.close(); }
}

if (run("E")) {
  { const { page, ctx } = await open({ keys: { ...signedIn, seshd_session: "null" }, hash: link("signup"), uid: X });
    check("E a link opened after a session expired takes nothing over", !(await saved(page)) && /PHOTOA/.test(await ls(page, "seshd_v1")), await saved(page));
    await ctx.close(); }
  for (const t of ["", "signup"]) {
    const { page, ctx } = await open({ keys: signedIn, hash: link(t) });
    check(`E a link${t ? " (type=" + t + ")" : ""} cannot replace the account you are in`, JSON.parse(await ls(page, "seshd_session") || "{}").user?.id === A, await ls(page, "seshd_session"));
    await ctx.close();
  }
  { const { page, w, ctx } = await open({ store: guestStore, keys: { seshd_guest: "1", ...flags }, hash: link("signup"), uid: X });
    check("E a link cannot take a guest's workouts", !w.some(x => /workout_history/.test(x.u)) && !(await ls(page, "seshd_session")) && /SECRET/.test(await ls(page, "seshd_v1")), w.map(x => x.u).join("|"));
    await ctx.close(); }
  { const { page, w, ctx } = await open({ store: guestStore, keys: { seshd_guest: "1", seshd_signup_email: "evil@x.com", ...flags }, hash: link("signup"), uid: X });
    check("E [control] the account a guest created HERE still receives their workouts", w.some(x => /workout_history/.test(x.u) && /SECRET/.test(x.b)) && JSON.parse(await ls(page, "seshd_session") || "{}").user?.id === X);
    await ctx.close(); }
}

if (run("F")) {
  let loads = 0;
  const row = [{ id: "cccccccc-1111-4111-8111-111111111111", user_id: A, day_name: "SECRET LEG DAY", exercises: lift, unit: "lbs", workout_date: today, created_at: new Date().toISOString() }];
  const { page, w, ctx } = await open({ keys: signedIn, rows: { "/rest/v1/workout_history": async () => { if (++loads > 1) await new Promise(z => setTimeout(z, 6000)); return row; } } });
  await nav(page, "Profile");
  await page.waitForTimeout(28000);   // the foreground refresh is throttled to once per 30s
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await page.waitForTimeout(500);
  check("F [control] a load is in flight at sign-out", loads > 1, loads);
  await page.locator('[aria-label*="ettings"]').locator("visible=true").first().click(); await page.waitForTimeout(900);
  const mark = w.length;
  await page.getByText(/^Sign out$/i).last().click(); await page.waitForTimeout(700);
  const c = page.getByRole("button", { name: /^sign out$/i }).locator("visible=true").last(); if (await c.count()) await c.click().catch(() => {});
  await page.waitForTimeout(8000);
  const out = w.slice(mark), iTok = out.findIndex(x => /profiles/.test(x.u) && /"push_token":null/.test(x.b)), iOut = out.findIndex(x => /logout/.test(x.u));
  check("F this phone's notifications are released before the login ends", iTok >= 0 && iOut > iTok, out.map(x => x.m + " " + x.u).join(" | "));
  check("F signing out leaves other devices signed in", iOut >= 0 && /scope=local/.test(out[iOut].u));
  check("F a load that finishes late writes nothing back", !/SECRET/.test(await ls(page, "seshd_v1") || "") && !(await ls(page, "seshd_session")), (await ls(page, "seshd_v1") || "").slice(0, 160));
  await ctx.close();
}
const signOut = async page => { await nav(page, "Profile"); await page.locator('[aria-label*="ettings"]').locator("visible=true").first().click(); await page.waitForTimeout(900);
  await page.getByText(/^Sign out$/i).last().click(); await page.waitForTimeout(500);
  const c = page.getByRole("button", { name: /^sign out$/i }).locator("visible=true").last(); if (await c.count()) await c.click().catch(() => {}); };
const signInB = async page => { await page.getByText(/sign in/i).last().click(); await page.waitForTimeout(700);
  await page.locator('input[type="email"], input[type="text"]').first().fill("b@x.com"); await page.locator('input[type="password"]').first().fill("passw0rd!!");
  await page.getByRole("button", { name: /^sign in|log in/i }).locator("visible=true").last().click(); };
if (run("G")) await Promise.all([
  (async () => {
    const { page, w, ctx } = await open({ keys: { ...signedIn, seshd_pending_workouts: pend } });
    let tried = 0;
    await page.route("**/rest/v1/workout_history**", async r => { if (r.request().method() !== "POST" || !/UNSENT/.test(r.request().postData() || "") || /tokB/.test(r.request().headers().authorization)) return r.fallback(); tried++; await new Promise(z => setTimeout(z, 9000)); return r.abort().catch(() => {}); });
    await page.evaluate(p => localStorage.setItem("seshd_pending_workouts", p), pend); await page.reload(); await page.waitForTimeout(2500);
    check("G [control] an unsent workout is being sent when they sign out", tried > 0, tried);
    await signOut(page); await page.waitForTimeout(10000);
    check("G a send that fails after sign-out puts nothing back", !/UNSENT/.test(await ls(page, "seshd_pending_workouts") || ""), await ls(page, "seshd_pending_workouts"));
    await signInB(page); await page.waitForTimeout(3500);
    check("G and the next person never uploads it", await saved(page) === B && !w.some(x => /tokB/.test(x.t) && /UNSENT/.test(x.b)));
    check("G it is still kept for its owner", /UNSENT/.test(await ls(page, `seshd_parked_${A}`) || ""));
    await ctx.close();
  })(),
  (async () => {
    const { page, ctx } = await open({ keys: { ...signedIn, seshd_pending_workouts: pend }, refreshOk: false });
    await page.evaluate(() => { let n = 1 << 20, i = 0; while (n > 8) { try { localStorage.setItem("seshd_fill" + i++, "x".repeat(n)); } catch { n >>= 1; } } });
    await page.getByText(/Start Tracking/i).first().click(); await page.waitForTimeout(1500);
    check("G a full phone still keeps the unsent workout", /UNSENT/.test(await ls(page, `seshd_parked_${A}`) || ""), await ls(page, `seshd_parked_${A}`));
    await ctx.close();
  })(),
  (async () => {
    const { page, w, ctx } = await open({ keys: signedIn, hash: link("recovery") });
    await page.waitForTimeout(29000); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await page.waitForTimeout(1500);
    await setPw(page);
    const put = w.filter(x => x.m === "PUT" && /auth\/v1\/user/.test(x.u));
    check("G a reset changes only the password of the account in the link", put.length === 1 && put[0].t === "Bearer tokX", put.map(x => x.t).join());
    check("G and leaves the person signed in here alone", await saved(page) === A && /PHOTOA|SECRET/.test(await ls(page, "seshd_v1")), await saved(page));
    await ctx.close();
  })(),
  (async () => {
    const { page, ctx } = await open({ keys: signedIn });
    let slow = 0;
    await page.route("**/auth/v1/token?grant_type=refresh_token**", async r => { slow++; await new Promise(z => setTimeout(z, 9000)); return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid Refresh Token" }) }).catch(() => {}); });
    await page.waitForTimeout(28500); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await page.waitForTimeout(400);
    check("G [control] the first person's refresh is in flight", slow > 0, slow);
    await signOut(page); await page.waitForTimeout(1500); await signInB(page); await page.waitForTimeout(8000);
    check("G its failure does not sign out the next person", await saved(page) === B, await saved(page));
    await ctx.close();
  })(),
]);
await br.close();
console.log(fails ? `\n${fails} FAILURE(S)` : "\nALL PASS");
process.exit(fails ? 1 : 0);

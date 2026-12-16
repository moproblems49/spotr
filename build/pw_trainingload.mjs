// The Training Load box on your profile: a bodyweight-only lifter sees it in SETS (their volume is
// 0, so it used to never appear), and a weighted lifter still sees lbs. Renders the real screen.
// Dec 16: it compares THIS WEEK (Mon-Sun) with your usual week by today, and on an ordinary week it
// is one quiet line — the full card only appears when the week stands out. The fixtures are built
// relative to today so both shapes are deterministic on any weekday: "heavy" puts six sessions'
// worth of work TODAY (always >= +100% of a 3-session usual week), "usual" repeats the baseline's
// own Mon/Wed/Fri pattern up to today.
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111";
let fail = 0; const check = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"} ${n}${d ? " — " + d : ""}`); if (!c) fail++; };
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = new Date(); today.setHours(12, 0, 0, 0);
const mon = new Date(today); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
const sess = (name, w, n) => ({ unit: "lbs", dayName: "A", finishedAt: 0, exercises: [{ name, sets: Array.from({ length: n }, () => ({ weight: w, reps: "8", done: true, type: "normal" })) }] });
const hist = (name, w) => { const h = {};
  for (let wk = 1; wk <= 5; wk++) for (const off of [0, 2, 4]) { const d = new Date(mon); d.setDate(d.getDate() - 7 * wk + off); h[key(d)] = { [`s${wk}${off}`]: { ...sess(name, w, 6), finishedAt: d.getTime() } }; }
  return h; };
const heavy = h => { h[key(today)] = Object.fromEntries([0,1,2,3,4,5].map(i => [`t${i}`, { ...sess(h.__n, h.__w, 6), finishedAt: today.getTime() }])); return h; };
const usual = (name, w) => { const h = hist(name, w); const dIdx = (today.getDay() + 6) % 7;
  for (const off of [0, 2, 4]) if (off <= dIdx) { const d = new Date(mon); d.setDate(d.getDate() + off); h[key(d)] = { [`u${off}`]: { ...sess(name, w, 6), finishedAt: d.getTime() } }; }
  return h; };
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
for (const [label, name, w, want, shape] of [["bodyweight", "Pull-Up", "", /\bsets\b/, "heavy"], ["weighted", "Barbell Bench Press", "135", /\blbs\b/, "heavy"], ["usual week", "Barbell Bench Press", "135", /\blbs\b/, "usual"]]) {
  const p = await b.newPage({ viewport: { width: 402, height: 874 } });
  const history = shape === "usual" ? usual(name, w) : (() => { const h = hist(name, w); h.__n = name; h.__w = w; heavy(h); delete h.__n; delete h.__w; return h; })();
  await p.addInitScript(([me, h]) => {
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, unit: "lbs", programs: [], history: h, workoutDates: Object.fromEntries(Object.keys(h).map(k => [k, true])), prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo" }, users: [] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  }, [ME, history]);
  await p.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: `{"access_token":"t","user":{"id":"${ME}"}}` }));
  await p.route("**/rest/v1/**", r => r.abort());
  await p.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2000);
  await p.locator('[aria-label="Profile"]').first().click().catch(() => {});
  await p.waitForTimeout(1500);
  const txt = await p.evaluate(() => document.querySelector("[data-training-load]")?.innerText || null);
  const compact = await p.evaluate(() => !!document.querySelector("[data-training-load-compact]"));
  if (shape === "usual") {
    check("[usual week] an ordinary week is the ONE-line compact box", compact && /On your usual pace/.test(txt || "") && /this week/.test(txt || ""), txt);
    check("[usual week] no bar, no breakdown on an ordinary week", compact && !/Usual by/.test(txt || ""), txt);
  } else {
    check(`[${label}] a week that stands out gets the full card`, !compact && /This week so far/.test(txt || "") && /Usual by (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day/.test(txt || ""), txt && txt.replace(/\n/g, " | "));
    check(`[${label}] six sessions' worth today reads well ahead`, /Well ahead/.test(txt || ""), txt && txt.replace(/\n/g, " | "));
  }
  check(`[${label}] the Training Load box renders`, !!txt, txt);
  check(`[${label}] measured in ${want.source.replace(/\\b/g, "")}`, !!txt && want.test(txt), txt && txt.replace(/\n/g, " | "));
  if (label === "bodyweight") check("[bodyweight] says why it's in sets", !!txt && /bodyweight/i.test(txt), txt);
  await p.close();
}
await b.close();
console.log(fail ? `${fail} FAIL(S)` : "ALL PASS"); process.exit(fail ? 1 : 0);

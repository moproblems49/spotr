// THE FINISH SCREEN LISTS EVERY LIFT THAT BEAT LAST TIME, NOT THE FIRST FOUR (Muse, Dec 18).
// It sliced the list to 4 with no "+N more", so a session where six lifts improved showed four
// and the other two read as "didn't improve". Six improved lifts here; all six must be named.
import { chromium } from "playwright-core";

const PORT = process.env.PORT || "8199";
const ME = "11111111-1111-4111-8111-111111111111";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };

const LIFTS = ["Barbell Row", "T-Bar Row", "Cable Shrug", "High Row (Machine)", "Lat Pulldown", "Seated Cable Row"];
let _n = 0; const uid = () => `u${++_n}`;
const S = w => Array.from({ length: 3 }, () => ({ id: uid(), weight: String(w), reps: "8", done: true, type: "normal" }));
const SESSION = { dayName: "Pull A", unit: "lbs", startedAt: Date.now() - 18e5,
  exercises: LIFTS.map(n => ({ id: uid(), name: n, reps: "8-10", sets: S(145) })) };
const lastWeek = new Date(Date.now() - 7 * 864e5);
const key = `${lastWeek.getFullYear()}-${String(lastWeek.getMonth() + 1).padStart(2, "0")}-${String(lastWeek.getDate()).padStart(2, "0")}`;
const HIST = [{ id: "22222222-2222-4222-8222-222222222222", user_id: ME, workout_date: key, day_name: "Pull A",
  unit: "lbs", duration_secs: 3000, created_at: new Date(lastWeek.getTime() + 36e5).toISOString(),
  exercises: LIFTS.map(n => ({ name: n, sets: [1, 2, 3].map(() => ({ weight: "135", reps: "8", done: true, type: "normal" })) })) }];

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });
page.setDefaultTimeout(5000);
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.addInitScript(([me, sess]) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs",
    programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], groups: [],
    profile: { username: "momo", name: "Mo" }, users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1");
  localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_active_session", JSON.stringify(sess));
  localStorage.setItem("seshd_wstart", String(Date.now() - 18e5));
}, [ME, SESSION]);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
await page.route("**/rest/v1/**", r => {
  const u = r.request().url();
  const J = b => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
  if (r.request().method() !== "GET") return J([{}]);
  if (/\/rest\/v1\/(public_)?profiles\?/.test(u)) return J([{ id: ME, username: "momo", name: "Mo", unit: "lbs", theme: "dark", seen_onboarding: true }]);
  // History comes from the STUB: loadUserData replaces history wholesale, so a localStorage seed
  // is gone before Finish and every lift would read as a first log (which the list hides).
  if (/\/rest\/v1\/workout_history\?/.test(u) && !/offset=[1-9]/.test(u)) return J(HIST);
  return J([]);
});
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2600);
await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find(x => /^finish$/i.test((x.textContent || "").trim())); b && b.click(); });
await page.waitForTimeout(700);
await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find(x => /^finish workout$/i.test((x.textContent || "").trim())); b && b.click(); });
await page.waitForTimeout(2600);

const R = await page.evaluate(() => {
  const card = document.getElementById("workout-card");
  if (!card) return null;
  const head = [...card.querySelectorAll("div")].find(d => (d.textContent || "").trim() === "BEAT LAST TIME");
  const box = head && head.parentElement;
  return { found: !!box, text: box ? box.innerText : "", clipped: card.scrollHeight - card.clientHeight };
});
check("[control] the finish card rendered", !!R, "no #workout-card");
check("[control] the BEAT LAST TIME list rendered", !!R?.found, "no list — history fixture did not reach the app?");
const named = LIFTS.filter(n => R?.text.includes(n));
check(`all ${LIFTS.length} improved lifts are listed`, named.length === LIFTS.length, `listed ${named.length}: ${named.join(", ")}`);
check("each shows its +10lbs gain", (R?.text.match(/\+10lbs/g) || []).length === LIFTS.length, R?.text.replace(/\n/g, " | ").slice(0, 300));
check("the longer list is not clipped by the card", R?.clipped === 0, `${R?.clipped}px cut`);

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

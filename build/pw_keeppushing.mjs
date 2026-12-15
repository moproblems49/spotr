// "KEEP PUSHING" MUST REACH THE SET CHIPS, NOT JUST HIDE THE BANNER (Mo, Dec 15 2026).
// Tapping "Keep pushing" on a plateau banner hid the banner and left every set's suggestion chip
// still saying "drop 10%" — the screen arguing with the choice just made. After the tap the chips
// must fall back to normal progression (never below last time's weight).
// Fixture: a genuine stall — 40x10 flat for three weeks on a 12-15 target.
import { chromium } from "playwright-core";
const PORT = process.env.PORT || "8199";
const ME = "11111111-1111-4111-8111-111111111111";
const EX = "Lateral Raises (Cable)";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const kd = n => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const sets = p => p.map(([w, r]) => ({ weight: String(w), reps: String(r), done: true, type: "normal" }));
const flat = [[40, 10], [40, 10], [40, 10]];
const HISTORY = Object.fromEntries([2, 9, 16, 23].map((n, i) =>
  [kd(n), { [`s${i}`]: { id: `s${i}`, dayName: "Push B", unit: "lbs", exercises: [{ name: EX, reps: "12-15", sets: sets(flat) }] } }]));
const SESSION = { dayName: "Push B", unit: "lbs",
  exercises: [{ name: EX, reps: "12-15", sets: Array.from({ length: 3 }, () => ({ weight: "", reps: "", done: false, type: "normal" })) }] };

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 428, height: 926 }, hasTouch: true, isMobile: true });
page.setDefaultTimeout(4000);
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 140)); });
await page.addInitScript(([me, hist, sess]) => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: hist,
    workoutDates: {}, prEvents: [], bodyLog: [], prs: {}, posts: [], profile: { username: "momo", name: "Mo" },
    users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: me, email: "m@e.com" } }));
  localStorage.setItem("seshd_onboarded", "1");
  localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_active_session", JSON.stringify(sess));
  localStorage.setItem("seshd_wstart", String(Date.now() - 12e5));
}, [ME, HISTORY, SESSION]);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
  body: JSON.stringify({ access_token: "t", refresh_token: "r", user: { id: ME, email: "m@e.com" } }) }));
await page.route("**/rest/v1/**", r => r.abort());
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2200);

const chips = () => page.evaluate(() => [...document.querySelectorAll("button")].map(el => (el.textContent || "").trim())
  .filter(t => /^\d+\s*[x×]\s*\d+$/.test(t)).map(t => parseInt(t, 10)));

check("[control] the plateau banner shows for a flat three weeks", await page.getByText("Keep pushing").count() === 1);
const before = await chips();
console.log(`  chips before: ${before.join(" ")}`);
check("[control] before the tap the chips suggest a deload", before.length === 3 && before.every(w => w < 40), before.join(" "));

await page.getByText("Keep pushing").click();
await page.waitForTimeout(400);
check("the banner is gone", await page.getByText("Keep pushing").count() === 0);
const after = await chips();
console.log(`  chips after:  ${after.join(" ")}`);
check("every set still has a suggestion", after.length === 3, after.join(" "));
check("no chip tells him to drop the weight after Keep pushing", after.length && after.every(w => w >= 40), after.join(" "));

// ── "Deload to X" is the OTHER button and must NOT reset the chips (audit, Dec 15): both buttons
// hide the banner, and when they shared one flag a set added after taking the deload suggested
// the stalled weight again.
await page.evaluate(() => localStorage.removeItem("seshd_dismissed_deloads"));
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForTimeout(2200);
const deloadBtn = page.getByText(/^Deload to \d+/);
check("[control] the banner is back on a fresh load", await deloadBtn.count() === 1);
await deloadBtn.click();
await page.waitForTimeout(300);
await page.getByText(/add set/i).first().click();
await page.waitForTimeout(400);
const afterDeload = await chips();
console.log(`  chips after Deload + Add Set: ${afterDeload.join(" ")}`);
check("a set added after taking the deload still suggests the deload weight",
  afterDeload.length >= 1 && afterDeload.every(w => w < 40), afterDeload.join(" "));

await browser.close();
console.log(`\n${fails === 0 ? "ALL PASS" : fails + " FAIL(S)"}`);
process.exit(fails ? 1 : 0);

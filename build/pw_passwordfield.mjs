// EVERY PASSWORD BOX HAS A SHOW/HIDE EYE, AND SIGN-UP / NEW-PASSWORD SHOW THE 8-CHARACTER RULE
// AS YOU TYPE ("reward early"). One shared PasswordField drives all three boxes.
//  - the eye flips type password <-> text and back, and does NOT steal focus (a blur would drop
//    the iOS keyboard every time someone checks what they typed);
//  - the value survives the flip;
//  - autoComplete is unchanged (AutoFill / password managers key on it);
//  - the hint is grey until 8 chars, green after; sign-in shows no hint.
import { chromium } from "playwright-core";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`  PASS ${l}`); else { fails++; console.log(`  FAIL ${l}${d ? " — " + d : ""}`); } };
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const ME = "11111111-1111-4111-8111-111111111111";

async function newPage() {
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => { fails++; console.log("  PAGEERROR:", e.message.slice(0, 140)); });
  await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ id: ME, email: "m@e.com", access_token: "t", refresh_token: "r", user: { id: ME, email: "m@e.com" } }) }));
  await page.route("**/rest/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  return page;
}
const type = (page, sel) => page.locator(sel).first().getAttribute("type");
const hint = page => page.evaluate(() => { const h = document.querySelector("[data-pw-hint]");
  return h ? { state: h.dataset.pwHint, color: getComputedStyle(h).color } : null; });

async function eyeChecks(page, sel, label) {
  const inp = page.locator(sel).first();
  await inp.click(); await inp.fill("hunter22x");
  check(`${label}: starts hidden`, (await type(page, sel)) === "password");
  const eye = page.locator(`${sel} + [data-pw-toggle]`).first();
  check(`${label}: eye is labelled`, (await eye.getAttribute("aria-label")) === "Show password");
  await eye.click();
  check(`${label}: tap shows the password`, (await type(page, sel)) === "text");
  check(`${label}: value survives`, (await inp.inputValue()) === "hunter22x");
  check(`${label}: focus stays in the field`, await inp.evaluate(el => document.activeElement === el));
  check(`${label}: label flips to Hide`, (await eye.getAttribute("aria-label")) === "Hide password");
  await eye.click();
  check(`${label}: second tap hides it again`, (await type(page, sel)) === "password");
}

// ── 1. sign-in + sign-up ─────────────────────────────────────────────────────
{
  const page = await newPage();
  await page.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find(x => /sign in$/i.test((x.textContent||"").trim())); b && b.click(); });
  await page.waitForTimeout(800);
  const sel = 'input[placeholder="Password"]';
  check("sign-in form reached", await page.locator(sel).count() > 0);
  check("sign-in keeps current-password autocomplete", (await page.locator(sel).getAttribute("autocomplete")) === "current-password");
  await eyeChecks(page, sel, "sign-in");
  check("sign-in shows NO length hint", (await hint(page)) === null);

  await page.locator(`${sel} + [data-pw-toggle]`).first().click();   // leave it SHOWN on sign-in
  check("[control] password shown on sign-in before switching", (await type(page, sel)) === "text");
  await page.evaluate(() => { const t = [...document.querySelectorAll("button")].find(x => /^sign up$/i.test((x.textContent||"").trim())); t && t.click(); });
  await page.waitForTimeout(700);
  check("switching to sign-up hides it again (so iOS can offer a strong password)", (await type(page, sel)) === "password");
  check("sign-up uses new-password autocomplete", (await page.locator(sel).getAttribute("autocomplete")) === "new-password");
  await page.locator(sel).fill("short");
  const h1 = await hint(page);
  check("sign-up: hint shows while short", h1 && h1.state === "unmet", JSON.stringify(h1));
  check("sign-up: no error before submit", !/at least 8 characters must|must be at least/i.test(await page.evaluate(() => document.body.innerText)));
  await page.locator(sel).fill("longenough1");
  const h2 = await hint(page);
  check("sign-up: hint turns met at 8+", h2 && h2.state === "met", JSON.stringify(h2));
  check("sign-up: met hint changes colour", h1 && h2 && h1.color !== h2.color, `${h1?.color} vs ${h2?.color}`);
  await page.close();
}

// ── 2. set-new-password (recovery link) ───────────────────────────────────────
{
  const page = await newPage();
  await page.goto("http://127.0.0.1:8199/#access_token=RAT&refresh_token=RRT&expires_in=3600&type=recovery", { waitUntil: "load" });
  await page.waitForTimeout(2500);
  check("recovery screen reached", /Set a new password/i.test(await page.evaluate(() => document.body.innerText)));
  await eyeChecks(page, 'input[placeholder="New password"]', "new password");
  await eyeChecks(page, 'input[placeholder="Repeat new password"]', "repeat password");
  check("exactly one hint (on the first field)", await page.locator("[data-pw-hint]").count() === 1);
  await page.close();
}

await browser.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);

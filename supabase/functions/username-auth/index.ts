// username-auth — sign in (or start a password reset) with a USERNAME, without ever handing the
// account's email address back to the client.
//
// WHY THIS EXISTS
// The app lets you sign in with a username, which needs a username -> email resolution because
// Supabase auth keys on email. That used to be done client-side by calling the SECURITY DEFINER
// RPC `email_for_username` with the public anon key. It worked, but it meant anyone at all --
// signed out, no account, just curl -- could POST a username and get back that person's real email
// address. Usernames are public (feed, search, profiles), so every user's email was harvestable by
// walking the list. The original comment on that code said it existed so the email column wouldn't
// have to be world-readable; the RPC re-opened exactly the same door from another side.
//
// Now the resolution happens HERE, with the service role, and only the resulting session crosses
// the wire. `email_for_username` has had EXECUTE revoked from anon/authenticated, so the client
// cannot perform the lookup even if it wanted to.
//
// SECURITY NOTES
// - Unknown username and wrong password return the SAME generic error. Otherwise this becomes a
//   username-existence oracle, which is the thing we just closed.
// - The password check goes through the real /auth/v1/token endpoint, so Supabase's own brute-force
//   rate limiting applies. Doing the comparison in SQL would have created an unthrottled
//   credential-testing oracle -- worse than the leak it replaced.
// - Recovery always answers {ok:true} whether or not the account exists, matching the app's
//   "if an account exists, we've sent a link" copy.
// - The password is never logged.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// One generic failure for every "we won't tell you why" case.
const INVALID = { error: "invalid_credentials", message: "That username or password is incorrect." };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }

  const action = String(body.action || "signin");
  const username = String(body.username || "").trim();
  // Cap the inputs. Nothing downstream needs more than this, and it keeps a caller from posting a
  // megabyte of text to be pushed through a database lookup on every request.
  if (!username || username.length > 64) return json(INVALID, 400);
  // An email here means the caller should have used the normal auth endpoints directly; refuse
  // rather than quietly acting as an open proxy for arbitrary email addresses.
  if (username.includes("@")) return json({ error: "use_email_endpoint" }, 400);

  // Captcha token from the app's Turnstile widget. This function calls GoTrue from the edge, where
  // no widget can run, so the client's token is forwarded as-is. Empty = bot protection off, and
  // every body below is byte-identical to before.
  const captcha = String(body.captchaToken || "").slice(0, 4096);
  const meta = captcha ? { gotrue_meta_security: { captcha_token: captcha } } : {};

  // Resolve username -> email with the SERVICE ROLE. This value never enters a response.
  let email: string | null = null;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/email_for_username`, {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_username: username }),
    });
    if (r.ok) {
      const raw = await r.json();
      if (typeof raw === "string") email = raw || null;
      else if (raw && typeof raw === "object") email = (raw.email_for_username ?? raw.email ?? null) as string | null;
    }
  } catch { /* fall through to the generic failure */ }

  // Same reason as the sign-in below: without the caller's own IP these all share one email allowance.
  const ip = req.headers.get("cf-connecting-ip") || "";
  const fromCaller = ip ? { "X-Forwarded-For": ip } : {};

  if (action === "recover") {
    // NEVER forward a caller-supplied redirect straight into the recovery email. Anyone can call
    // this function, so an attacker could ask for a genuine Seshd password-reset email for someone
    // else's username pointing at their own site -- the victim clicks, and the recovery token
    // arrives on the attacker's page. That is account takeover.
    // Supabase does enforce its own Redirect URLs allowlist, but this function must not depend on a
    // dashboard setting it cannot see, so pin the destination here too. Anything unrecognised
    // silently falls back to production rather than erroring (no signal to probe with).
    const ALLOWED = ["https://spotr-drab.vercel.app", "http://localhost:5173", "http://localhost:4173"];
    const asked = String(body.redirectTo || "");
    const redirectTo = ALLOWED.includes(asked) ? asked : "https://spotr-drab.vercel.app";
    // Always report success — revealing "no such user" here would undo the enumeration fix.
    if (email) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`, {
          method: "POST",
          headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, "Content-Type": "application/json", ...fromCaller },
          body: JSON.stringify({ email, ...meta }),
        });
      } catch { /* still answer ok */ }
    }
    return json({ ok: true });
  }

  if (action === "resend") {
    // Resend the signup confirmation for a username. Same rules as recover: the address never
    // leaves this function, and the answer is always ok so it cannot be used to probe usernames.
    if (email) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/resend`, {
          method: "POST",
          headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, "Content-Type": "application/json", ...fromCaller },
          body: JSON.stringify({ type: "signup", email, ...meta }),
        });
      } catch { /* still answer ok */ }
    }
    return json({ ok: true });
  }

  // ── sign in ──────────────────────────────────────────────────────────────────────────────────
  const password = String(body.password || "");
  if (!password || password.length > 200) return json(INVALID, 400);
  if (!email) return json(INVALID, 400);   // same shape as a wrong password, deliberately

  // ★ FORWARD THE CALLER'S IP, OR EVERY USERNAME LOGIN IN THE APP SHARES ONE THROTTLE BUCKET.
  // GoTrue keys its sign-in rate limit on the client IP and honours X-Forwarded-For. This function
  // calls it from the edge runtime, so without this every username sign-in arrived from the SAME
  // address: one person guessing passwords against any account would 429 username login for ALL
  // users (a login outage), and there was no per-caller cost to guessing.
  // `cf-connecting-ip` specifically, NOT the caller's own x-forwarded-for: Cloudflare SETS
  // cf-connecting-ip and overwrites anything the client sends, and a spoofed one is refused at the
  // edge — whereas x-forwarded-for is caller-controlled and would let an attacker mint a fresh
  // bucket per request, which is worse than having no limit because it looks like one.
  const callerIp = req.headers.get("cf-connecting-ip") || "";
  try {
    const t = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: ANON_KEY,
        "Content-Type": "application/json",
        ...(callerIp ? { "X-Forwarded-For": callerIp } : {}),
      },
      body: JSON.stringify({ email, password, ...meta }),
    });
    const session = await t.json();
    if (!t.ok || !session?.access_token) {
      // Pass through a rate-limit signal so the app can say something useful, but nothing else.
      if (t.status === 429) return json({ error: "rate_limited", message: "Too many attempts. Try again shortly." }, 429);
      // GoTrue only reports email_not_confirmed when the password was RIGHT (measured Nov 23 2026:
      // a wrong password on an unconfirmed account still returns invalid_credentials), so passing
      // it through reveals nothing a caller without the password could learn. Without it a new
      // user signing in by username before confirming was told their password was wrong.
      if (session?.error_code === "email_not_confirmed") return json({ error: "email_not_confirmed" }, 400);
      // A refused captcha says nothing about the account, so it is safe to name — and without it
      // the person would be told their password was wrong when it was the security check.
      if (session?.error_code === "captcha_failed") return json({ error: "captcha_failed" }, 400);
      return json(INVALID, 400);
    }
    return json(session);
  } catch {
    return json({ error: "server_error" }, 500);
  }
});

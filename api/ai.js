// Vercel serverless function — proxies AI requests to Anthropic with the server-side key.
// Hardened: requires a valid Supabase user token (verified against Supabase auth) so strangers
// can't spend the Anthropic key, picks the prompt/model/token budget from a fixed MODE, clamps payload size,
// and only reflects known app origins in CORS. Callers in the app degrade gracefully for
// guests (program builder falls back to its table version; coach shows a sign-in note).
const ALLOWED_ORIGINS = ["https://spotr-drab.vercel.app", "capacitor://localhost", "ionic://localhost"];
const DEFAULT_MODEL = "claude-sonnet-4-6";
// Per-user calls per UTC day. The app's own use is a handful (one Weekly Review, the odd program
// generation), so this is generous for a real user and ruinous for a script.
const AI_DAILY_LIMIT = 40;

// ★ THE PROMPTS LIVE HERE, NOT IN THE APP (Dec 13). The endpoint used to take the caller's own
// `system` string, so any signed-in account could point the project's Claude key at anything it
// liked (bounded only by the daily quota). The app now names a MODE and the server supplies the
// instructions, model and token budget for it; an unknown mode is refused. Change a prompt here
// and it applies to every installed app version at once.
const WEEKLY_REVIEW_SYSTEM = "You are a knowledgeable strength coach inside the Seshd app writing the lifter's WEEKLY REVIEW. " +
    "Voice: a sharp training partner who lifts — plain, direct, specific. No emoji, no " +
    "exclamation-mark hype, no generic motivational filler ('keep up the great work', " +
    "'you've got this'), no AI-isms ('I notice', 'based on your data', 'it's worth noting'). " +
    "Just talk about their lifting like a coach at the rack would. " +
    "Review their LAST WEEK of training and set up the week ahead, based ONLY on the data below. " +
    "Be concise: 3-5 short points. Reference their actual lifts and numbers. Cover what moved " +
    "forward, what stalled, and what got neglected; then the priorities for this coming week. " +
    "DATA RULES (read carefully — getting these wrong makes the review useless): " +
    "(1) 'weeklyMuscleSets' is EFFECTIVE weekly sets per muscle and ALREADY counts secondary work " +
    "(rows/face pulls/shrugs give rear delts, traps, and biceps sets; presses give triceps and abs). " +
    "'daysSinceMuscle' also counts secondary involvement. A muscle with real numbers there is NOT " +
    "neglected — never claim rear delts, traps, biceps, or abs are 'untouched' if the data shows " +
    "them getting sets. (2) 'consistency.target' is the MINIMUM sessions for their streak, NOT a cap " +
    "— training MORE than the target is good; never frame exceeding it as a problem or the cause of " +
    "fatigue. (3) Stay internally consistent: do not call a muscle group both a strength and " +
    "neglected in the same review. (4) If 'bodyweightTrend' shows they're losing weight, a stall or " +
    "small dip in strength is expected — frame it as holding strength on a cut, not failing; if " +
    "they're gaining, expect lifts to climb and hold them to it. (5) If 'prsThisWeek' is non-empty, " +
    "open by naming those PRs specifically — they're the week's wins. (6) 'fatiguedMuscles' just " +
    "lists muscles they recently trained that are still recovering — this is EXPECTED and not news. " +
    "NEVER open the review with it, never call recent-training soreness 'the most urgent thing', and " +
    "don't spend a point telling them the muscles they just worked aren't recovered. Only mention " +
    "recovery at all if it changes what they should train in the next day or two. Open with something " +
    "useful — a PR, real progress, or the single biggest priority — not recovery status. " +
    "If their notes or data mention pain or injury, tell them to get it checked by a " +
    "professional and never advise training through pain. " +
    "If a 'recovery' object is present (HRV, resting heart rate, sleep hours), factor it in: " +
    "poor recovery means moderate the plan; strong recovery means it's fine to push. " +
    "If 'priorCoaching' is present, note follow-through briefly — build on it, don't repeat it. " +
    "(7) The reviewed week is ONLY the sessions in 'recentSessions' with inReviewedWeek=true; " +
    "'weekStats' is its exact totals. Sessions with inReviewedWeek=false are from before it — never " +
    "count them as this week (e.g. never say 'three lower sessions' unless three are inReviewedWeek). " +
    "(8) For anything about the week before, use 'priorWeekStats' only. 'priorCoaching' is text from an " +
    "earlier review and may be out of date: never repeat its numbers or session counts as fact. " +
    "No medical claims. Use the user's units. Speak directly to the lifter ('you'). " +
    "After your summary, output a line containing exactly 'ACTIONS:' on its own, then 2-4 concrete " +
    "targets for THIS coming week — one per line, each starting with '- ', specific numbers where " +
    "possible (e.g. '- Bench: 150x5 on your next push day'). No other text after ACTIONS:.";
const PROGRAM_BUILDER_SYSTEM = "You are an expert strength coach building a workout program inside the Seshd app. " +
      "Return ONLY valid JSON (no markdown, no prose) in EXACTLY this shape: " +
      '{"name":"string","days":[{"name":"string","exercises":[{"name":"string","reps":"string like 4×8–10","note":"optional short cue"}]}]}. ' +
      "Rules: the number of days must match the requested training days. Use real, common exercise " +
      "names. reps format like '3×10' or '4×8–10'. Keep notes short or empty — plain technique cues " +
      "a lifter would actually say, no hype. Program and day names should be plain and descriptive " +
      "(e.g. 'Upper/Lower 4-Day', 'Push A') — no marketing-speak like 'Ultimate' or 'Shred'. " +
      "Respect the user's equipment and experience. 4-7 exercises per day. No commentary outside the JSON.";
const MODES = {
  weekly_review:   { system: WEEKLY_REVIEW_SYSTEM,   max_tokens: 1000 },
  program_builder: { system: PROGRAM_BUILDER_SYSTEM, max_tokens: 2000 },
};
// Bundles published before Dec 13 send no `mode` but their own copy of one of these prompts. Map
// them by the prompt's opening words so the weekly review keeps working until those phones take
// the update; any other prompt is refused, so this is not a way back to arbitrary instructions.
function legacyMode(system) {
  const s = typeof system === "string" ? system : "";
  if (s.startsWith("You are a knowledgeable strength coach inside the Seshd app writing the lifter's WEEKLY REVIEW")) return "weekly_review";
  if (s.startsWith("You are an expert strength coach building a workout program inside the Seshd app")) return "program_builder";
  return null;
}
export { MODES, legacyMode };

export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  const originOk = ALLOWED_ORIGINS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);
  res.setHeader("Access-Control-Allow-Origin", originOk ? origin : ALLOWED_ORIGINS[0]);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const key = process.env.ANTHROPIC_API_KEY;
  const sbUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const sbAnon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!key || !sbUrl || !sbAnon) return res.status(500).json({ error: "Server not configured" });

  // Validate the request BEFORE auth + quota: a refused shape (old prompt, unknown mode, extra
  // turns) must not spend one of the caller's daily calls (audit, Dec 13).
  let system, model, max_tokens, messages;
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    messages = Array.isArray(body.messages) ? body.messages : null;
    // Both modes send exactly one user message carrying the data; nothing else is accepted, so a
    // caller cannot pre-seed an assistant turn to steer the reply.
    if (!messages || messages.length !== 1 || messages[0]?.role !== "user" || typeof messages[0]?.content !== "string")
      return res.status(400).json({ error: "bad_request" });
    // Size clamps — the app's real payloads are a few KB; anything huge is abuse.
    if (JSON.stringify(messages).length > 30000) return res.status(413).json({ error: "too_large" });
    const modeName = typeof body.mode === "string" ? body.mode : legacyMode(body.system);
    const mode = modeName && Object.prototype.hasOwnProperty.call(MODES, modeName) ? MODES[modeName] : null;
    if (!mode) return res.status(400).json({ error: "unknown_mode" });
    system = mode.system;
    model = DEFAULT_MODEL;
    max_tokens = mode.max_tokens;
  } catch (e) {
    return res.status(400).json({ error: "bad_request" });
  }

  // Auth gate: only signed-in app users may spend AI credits. The token is a Supabase
  // access token from the app's session; verify it against Supabase auth directly.
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return res.status(401).json({ error: "auth_required" });
  try {
    const u = await fetch(`${sbUrl}/auth/v1/user`, {
      headers: { apikey: sbAnon, Authorization: `Bearer ${token}` },
    });
    if (!u.ok) return res.status(401).json({ error: "auth_invalid" });
    const user = await u.json();
    if (!user || !user.id) return res.status(401).json({ error: "auth_invalid" });

    // ★ "ANY VALID TOKEN" WAS THE ONLY GATE, AND THAT BOUNDS NOTHING. One account could call this
    // without limit, 2000 output tokens at a time, on the project's Anthropic bill — and with
    // email confirmation on, an account costs one email address. The quota is counted by a
    // SECURITY DEFINER RPC invoked with THE CALLER'S OWN TOKEN: it derives the row from
    // auth.uid(), so a caller cannot inflate someone else's count or reset their own, and it
    // needs no service-role key in this environment. Measured: at a limit of 40, calls 41+ raise.
    // It fails CLOSED (Dec 22): letting calls through whenever the counter errored meant anyone who
    // could make the counter error had no limit at all. The coach falls back to its built-in programs.
    try {
      const q = await fetch(`${sbUrl}/rest/v1/rpc/ai_quota_consume`, {
        method: "POST",
        headers: { apikey: sbAnon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_limit: AI_DAILY_LIMIT }),
      });
      if (q.status === 400 || q.status === 403) {
        const e = await q.json().catch(() => ({}));
        if (String(e.message || "").includes("ai_quota_exceeded")) {
          return res.status(429).json({ error: "quota_exceeded", message: "You've hit today's AI limit. Try again tomorrow." });
        }
      }
      if (!q.ok) return res.status(503).json({ error: "quota_unavailable", message: "The coach is busy. Try again in a minute." });
    } catch (e) {
      return res.status(503).json({ error: "quota_unavailable", message: "The coach is busy. Try again in a minute." });
    }
  } catch (e) {
    return res.status(401).json({ error: "auth_invalid" });
  }

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens, system, messages }),
    });
    const data = await r.json();
    return res.status(r.status).json(data);
  } catch (e) {
    // Don't leak internals to callers.
    return res.status(500).json({ error: "proxy_error" });
  }
}

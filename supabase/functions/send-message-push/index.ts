// Supabase Edge Function: send-message-push
// Fires an APNs push when a new row lands in `messages` (a DM: one recipient) or in
// `group_posts` (a group chat message: every member except the author).
// Wire-up: AFTER INSERT triggers on both tables call supabase_functions.invoke_push_webhook
// ('send-message-push'), which POSTs the row with the shared x-webhook-secret header.
//
// Environment handling (verified live 2026-07-20): TestFlight/App Store builds register
// PRODUCTION APNs tokens; direct Xcode debug builds register SANDBOX tokens. We send to the
// APNS_ENV host first and, on a BadDeviceToken rejection, retry once against the other host.
// NOTE: this project's .p8 key is PRODUCTION-ONLY (sandbox retry returns 403
// BadEnvironmentKeyInToken), so pushes only reach TestFlight/App Store builds — that's fine;
// test pushes via TestFlight. The fallback stays for the day the key is ever re-issued.
// - SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected automatically.
// - Deployed with verify_jwt=false: the webhook authenticates with x-webhook-secret instead.

import { importPKCS8, SignJWT } from "https://deno.land/x/jose@v5.9.6/index.ts";

const APNS_KEY_ID = Deno.env.get("APNS_KEY_ID") ?? "";
const APNS_TEAM_ID = Deno.env.get("APNS_TEAM_ID") ?? "";
const APNS_TOPIC = Deno.env.get("APNS_TOPIC") ?? "com.seshd.app";
const APNS_HOST = (Deno.env.get("APNS_ENV") ?? "production") === "sandbox"
  ? "https://api.sandbox.push.apple.com"
  : "https://api.push.apple.com";
const APNS_HOST_OTHER = APNS_HOST.includes("sandbox")
  ? "https://api.push.apple.com"
  : "https://api.sandbox.push.apple.com";
const APNS_PRIVATE_KEY = (Deno.env.get("APNS_PRIVATE_KEY") ?? "").replace(/\\n/g, "\n");

// Shared secret so only the database webhook can trigger pushes (the function URL is public).
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A display name is whatever someone typed, and it becomes the title of a notification under OUR icon.
// One line, short, and never something that reads as if the app itself were talking.
const plain = (v: unknown, n: number) => String(v ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, n);
// Look-alikes count too: "S3shd", or Cyrillic letters mixed into Latin ones.
function pretends(name: string): boolean {
  const n = name.normalize("NFKD").toLowerCase();
  if (/\p{Script=Latin}/u.test(n) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(n)) return true;
  const letters = n.replace(/[013457]/g, (c) => "oieast"["013457".indexOf(c)]).replace(/[^a-z]/g, "");
  return /seshd|support|official|admin|security|moderator|youraccount|https?|www/.test(letters);
}
function label(p: { name?: string; username?: string } | null | undefined, fallback: string): string {
  const handle = p?.username ? `@${plain(p.username, 30)}` : "";
  const name = plain(p?.name, 40);
  return (name && !pretends(name) ? name : handle) || fallback;
}

async function apnsJwt(): Promise<string> {
  const key = await importPKCS8(APNS_PRIVATE_KEY, "ES256");
  return await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: APNS_KEY_ID })
    .setIssuer(APNS_TEAM_ID)
    .setIssuedAt()
    .sign(key);
}

// Send to the configured APNs host; on BadDeviceToken retry once against the other host.
async function apnsSend(token: string, jwt: string, payload: unknown): Promise<Response> {
  const send = (host: string) =>
    fetch(`${host}/3/device/${token}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${jwt}`,
        "apns-topic": APNS_TOPIC,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  let res = await send(APNS_HOST);
  if (res.status === 400) {
    const txt = await res.clone().text().catch(() => "");
    if (/BadDeviceToken/i.test(txt)) res = await send(APNS_HOST_OTHER);
  }
  return res;
}

async function sbGet(path: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
  });
  return r.ok ? await r.json() : null;
}

// Exact row count without fetching rows (content-range header). Used for the badge number.
async function sbCount(path: string): Promise<number | null> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: "HEAD",
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, Prefer: "count=exact" },
  });
  const range = r.headers.get("content-range"); // e.g. "0-24/25" or "*/3"
  const total = range?.split("/")[1];
  const n = total ? parseInt(total) : NaN;
  return Number.isFinite(n) ? n : null;
}

async function clearDeadToken(userId: string) {
  await fetch(`${SB_URL}/rest/v1/profiles?id=eq.${userId}`, {
    method: "PATCH",
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ push_token: null }),
  });
}

// One line describing a group message, for the lock screen.
function groupBody(record: Record<string, unknown>): string {
  const caption = String(record.caption ?? "").trim();
  const shared = /\/p\/[0-9a-f-]{36}/i.test(caption);
  if (record.type === "workout") {
    const name = (record.workout as { name?: string } | null)?.name;
    return caption && !shared ? caption : `Shared a workout${name ? `: ${name}` : ""}`;
  }
  if (shared) return "Shared a post";
  if (record.image_url && !caption) return "📷 Photo";
  return caption || (record.image_url ? "📷 Photo" : "New message");
}

async function handleGroup(record: Record<string, unknown>): Promise<Response> {
  const groupId = String(record.group_id ?? "");
  const authorId = String(record.user_id ?? "");
  if (!UUID_RE.test(groupId) || !UUID_RE.test(authorId)) return new Response("ignored", { status: 200 });

  const [groupRows, authorRows] = await Promise.all([
    sbGet(`groups?id=eq.${groupId}&select=name,member_ids`),
    sbGet(`profiles?id=eq.${authorId}&select=name,username`),
  ]);
  const group = groupRows?.[0];
  if (!group) return new Response("no group", { status: 200 });
  const recipients: string[] = (group.member_ids || []).filter((m: string) => m !== authorId && UUID_RE.test(m));
  if (!recipients.length) return new Response("no recipients", { status: 200 });

  const ids = recipients.join(",");
  const [profiles, states, blocks] = await Promise.all([
    sbGet(`profiles?id=in.(${ids})&select=id,push_token,notification_prefs`),
    sbGet(`group_member_state?group_id=eq.${groupId}&user_id=in.(${ids})&select=user_id,muted`),
    sbGet(`blocked_users?or=(blocker_id.eq.${authorId},blocked_id.eq.${authorId})&select=blocker_id,blocked_id`),
  ]);
  // Fail CLOSED: if we could not learn who muted the group or who is blocked, notify nobody rather
  // than buzz someone who asked not to be.
  if (!profiles || !states || !blocks) return new Response("lookup failed", { status: 200 });
  const muted = new Set(states.filter((s: { muted: boolean }) => s.muted).map((s: { user_id: string }) => s.user_id));
  const blocked = new Set<string>();
  for (const b of blocks) blocked.add(b.blocker_id === authorId ? b.blocked_id : b.blocker_id);

  const author = authorRows?.[0];
  const who = label(author, "Someone");
  const title = pretends(plain(group.name, 80)) ? "Group chat" : plain(group.name, 80) || "Group";
  const body = `${who}: ${groupBody(record)}`.slice(0, 160);

  const targets = profiles.filter((p: { id: string; push_token?: string; notification_prefs?: { messages?: boolean } }) =>
    p.push_token && !muted.has(p.id) && !blocked.has(p.id) && p.notification_prefs?.messages !== false);
  if (!targets.length) return new Response("nobody to notify", { status: 200 });

  const jwt = await apnsJwt();
  const results: Record<string, number> = {};
  await Promise.all(targets.map(async (p: { id: string; push_token: string }) => {
    try {
      const res = await apnsSend(p.push_token, jwt, {
        aps: { alert: { title, body }, sound: "default", "thread-id": `group-${groupId}` },
        type: "group",
        groupId,
      });
      results[p.id] = res.status;
      if (res.status === 410) await clearDeadToken(p.id);
    } catch (_) { results[p.id] = 0; }
  }));
  return new Response(JSON.stringify({ group: results }), { status: 200 });
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return new Response("method", { status: 405 });
    if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
      return new Response("unauthorized", { status: 401 });
    }
    const payload = await req.json();
    const record = payload?.record;
    if (payload?.type !== "INSERT" || !record) return new Response("ignored", { status: 200 });
    if (payload?.table === "group_posts") return await handleGroup(record);
    if (!record.recipient_id || !record.sender_id) return new Response("ignored", { status: 200 });

    // Recipient's device token + sender's display name, in parallel.
    const [recipRows, senderRows] = await Promise.all([
      sbGet(`profiles?id=eq.${record.recipient_id}&select=push_token,notification_prefs`),
      sbGet(`profiles?id=eq.${record.sender_id}&select=name,username`),
    ]);
    const recip = recipRows?.[0];
    const token = recip?.push_token;
    if (!token) return new Response("no token", { status: 200 });
    if (recip?.notification_prefs?.messages === false) return new Response("muted", { status: 200 });
    const sender = senderRows?.[0];
    const title = label(sender, "New message");

    // App-icon badge = recipient's total unread DMs. Best-effort.
    const unread = await sbCount(`messages?recipient_id=eq.${record.recipient_id}&read_at=is.null&select=id`).catch(() => null);

    const body = String(record.text ?? "").slice(0, 140);
    const jwt = await apnsJwt();
    const res = await apnsSend(token, jwt, {
      aps: {
        alert: { title, body },
        sound: "default",
        "thread-id": `dm-${record.sender_id}`,
        ...(unread != null ? { badge: unread } : {}),
      },
      type: "dm",
      senderId: record.sender_id,
    });

    // 410 = token is dead (app deleted) — clear it so we stop trying.
    if (res.status === 410) await clearDeadToken(String(record.recipient_id));

    return new Response(JSON.stringify({ apns: res.status }), { status: 200 });
  } catch (e) {
    // Never bounce the webhook — a push failing must not affect message delivery.
    return new Response(JSON.stringify({ error: String(e) }), { status: 200 });
  }
});

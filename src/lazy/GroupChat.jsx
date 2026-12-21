// Lazy-loaded: a group chat (GroupChatView), its info sheet, and the new-group flow.
// ★ A GROUP IS A CHAT NOW (Mo, Dec 20 2026: "work how Instagram or Snapchat groups work"). It used
// to be a mini-feed reached from Discover; it lives inside Messages beside the DMs. The rows are
// still `group_posts` — that table already had text, private photos, workout cards and a
// reactions map, so no history moved and the finish sheet's "Groups only" share keeps working
// unchanged. Rules that live in the DATABASE, not here (migration group_chats_v1):
//   - any member may add people THEY follow (accepted, not blocked) and rename the group;
//   - only the creator removes others; a leaving creator hands the group to the next member
//     (leave goes through the `leave_group` RPC, which is what makes that handover possible);
//   - a reaction change may only touch your OWN key (react_group_post is atomic, so two people
//     reacting at once can no longer overwrite each other);
//   - read position + mute live in group_member_state; `group_inbox()` feeds the Messages list.
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { workingDone, dateFromKey } from "../engine/core.js";
import { postWorkoutPayload, sessionVolume } from "../engine/workout.js";
import { prsBySession } from "../engine/insights.js";
import {
  F, MONO, Icon, Avatar, Spinner, Sheet, Switch, HrStat, toast, haptic, confirmAction, reportContent,
  sb, loadSession, saveSession, uploadGroupImage, signGroupImage, deleteGroupImage, fmtTime, hrInline,
  asUuidOrNull, SharedPostLink, safeMediaSrc, SHOW_WORKOUT_KCAL,
} from "../App.jsx";

const _groupDrafts = new Map();
export const GROUP_REACTIONS = ["🔥", "💪", "👏", "🏆", "😂", "❤️"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokNow(token) { return token || loadSession()?.access_token; }
// Same shape as MessagesScreen's: an expired access token is refreshed once and the call retried.
async function q(path, opts, token) {
  try { return await sb.query(path, opts, tokNow(token)); }
  catch (e) {
    const saved = loadSession();
    if (!saved?.refresh_token || e?.httpStatus !== 401) throw e;
    const fresh = await sb.refreshToken(saved.refresh_token);
    const merged = { ...saved, ...fresh };
    saveSession(merged);
    return await sb.query(path, opts, merged.access_token);
  }
}

// sb.rpc has no refresh-and-retry of its own; an expired token made react/leave/read fail as
// "check connection". Retry once after a refresh, only when the error is an auth one, so a
// genuine refusal ("Not a member") is never re-sent.
async function rpcR(fn, params, token) {
  try { return await sb.rpc(fn, params, tokNow(token)); }
  catch (e) {
    const saved = loadSession();
    if (!saved?.refresh_token || !/jwt|expired|401|unauthorized/i.test(String(e?.message || ""))) throw e;
    const fresh = await sb.refreshToken(saved.refresh_token);
    const merged = { ...saved, ...fresh };
    saveSession(merged);
    return await sb.rpc(fn, params, merged.access_token);
  }
}

// A group row from the server, in the store's shape.
export function groupFromRow(r) {
  return { id: r.id ?? r.group_id, name: r.name, description: r.description || "", icon: r.icon || "🏋️", createdBy: r.created_by, members: r.member_ids || [] };
}

function fmtMsgTime(ts) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const days = Math.floor((now - d) / 86400000);
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" }) + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

// People I can add to a group: we FOLLOW EACH OTHER (both accepted), not blocked, not already in
// it (Mo, Dec 20 2026: Snapchat-style "friends" — a one-way follow of a public account is one tap
// with no approval, so it let anyone add any public user). The server enforces exactly this, so
// the picker only ever offers people the write will accept.
export function addablePeople(store, currentUserId, exclude = []) {
  const meU = (store.users || []).find(u => u.id === currentUserId);
  const blocked = store.blockedUsers || [];
  const skip = new Set([currentUserId, ...exclude]);
  const followsMe = new Set(meU?.followers || []);
  return (meU?.following || [])
    .filter(id => followsMe.has(id) && !skip.has(id) && !blocked.includes(id))
    .map(id => (store.users || []).find(u => u.id === id))
    .filter(Boolean);
}

// A one-line preview of a group message, for the Messages list.
export function groupPreview(row) {
  const caption = String(row?.last_caption || row?.caption || "").trim();
  const type = row?.last_type || row?.type;
  if (type === "workout") return "Shared a workout";
  if (/https?:\/\/\S*\/p\/[0-9a-f-]{36}/i.test(caption)) return "Shared a post";
  if (type === "photo" && !caption) return "📷 Photo";
  return caption || (type === "photo" ? "📷 Photo" : "");
}

// Stacked avatars for a group — first two other members.
export function GroupAvatar({ group, store, currentUserId, size = 46, C }) {
  const others = (group?.members || []).filter(m => m !== currentUserId)
    .map(id => (store.users || []).find(u => u.id === id)).filter(Boolean).slice(0, 2);
  if (others.length < 2) {
    return (
      <div style={{ width:size, height:size, borderRadius:"50%", background:C.divider, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
        <Icon name="users" size={Math.round(size * 0.44)} color={C.text}/>
      </div>
    );
  }
  const s = Math.round(size * 0.7);
  return (
    <div style={{ width:size, height:size, position:"relative", flexShrink:0 }} aria-hidden="true">
      <div style={{ position:"absolute", top:0, right:0 }}><Avatar user={others[0]} size={s} C={C}/></div>
      <div style={{ position:"absolute", bottom:0, left:0, borderRadius:"50%", boxShadow:`0 0 0 2px ${C.bg}` }}><Avatar user={others[1]} size={s} C={C}/></div>
    </div>
  );
}

// A workout card inside a bubble. Same content as the old group feed card, compacted.
function WorkoutBubble({ w, C, ink }) {
  return (
    <div data-group-workout style={{ minWidth:200 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:10, marginBottom:8 }}>
        <div style={{ fontSize:14, fontWeight:800, color:ink, letterSpacing:-0.2 }}>{w.name || "Workout"}</div>
        <div style={{ display:"flex", gap:10, flexShrink:0 }}>
          {w.duration > 0 && (
            <div style={{ textAlign:"right" }}>
              <div style={{ fontSize:12, fontWeight:800, color:ink, fontFamily:MONO }}>{Math.max(1, Math.floor(w.duration / 60))}m</div>
              <div style={{ fontSize:10, color:ink, opacity:0.7, letterSpacing:1 }}>TIME</div>
            </div>
          )}
          {w.volume > 0 && (
            <div style={{ textAlign:"right" }}>
              <div style={{ fontSize:12, fontWeight:800, color:ink, fontFamily:MONO }}>{w.volume >= 1000 ? (w.volume / 1000).toFixed(1) + "k" : w.volume}</div>
              <div style={{ fontSize:10, color:ink, opacity:0.7, letterSpacing:1 }}>VOL</div>
            </div>
          )}
          {SHOW_WORKOUT_KCAL && w.hrSummary?.kcal > 0 && (
            <div style={{ textAlign:"right" }}>
              <div style={{ fontSize:12, fontWeight:800, color:ink, fontFamily:MONO }}>{w.hrSummary.kcal}</div>
              <div style={{ fontSize:10, color:ink, opacity:0.7, letterSpacing:1 }}>KCAL</div>
            </div>
          )}
          <HrStat hr={w.hrSummary} C={C} size={12} align="right"/>
        </div>
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
        {(w.exercises || []).slice(0, 8).map((ex, i) => (
          <div key={i}>
            <div style={{ display:"flex", alignItems:"center", gap:5, marginBottom:3 }}>
              <span style={{ fontSize:12, fontWeight:700, color:ink }}>{ex.name}</span>
              {ex.isPR && (
                <span role="img" aria-label="Personal record" title="Personal record" data-pr-marker="1" style={{ display:"inline-flex", lineHeight:1 }}>
                  <Icon name="trophy" size={11} color={C.gold} strokeWidth={2.2}/>
                </span>
              )}
            </div>
            <div style={{ fontSize:11, color:ink, opacity:0.78, fontFamily:MONO }}>
              {(ex.sets || []).map(s => (s.w > 0 ? `${s.w}×${s.r}` : `${s.r} reps`)).join("  ")}
            </div>
          </div>
        ))}
        {(w.exercises || []).length > 8 && <div style={{ fontSize:11, color:ink, opacity:0.7 }}>+{w.exercises.length - 8} more</div>}
      </div>
    </div>
  );
}

// Signed URLs for private group photos (1h TTL, renewed 5 min early — the old feed's cache
// rule, kept for the same reason: a chat left open for an hour must not go blank).
function useSignedImages(posts, token) {
  const [signed, setSigned] = useState({});
  const [tick, setTick] = useState(0);
  // ★ IN-FLIGHT PATHS LIVE IN A REF AND A RE-RUN NEVER CANCELS THEM. The thread refetches every
  // 4s, which re-runs this effect; cancelling on re-run meant a signing that took longer than one
  // poll was thrown away every time, and on a slow link the photos never appeared (audit).
  const inFlight = useRef(new Set());
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const isPath = (v) => typeof v === "string" && v.length > 0 && !/^(https?:|data:|blob:)/i.test(v);
  useEffect(() => {
    const t = tokNow(token);
    if (!t) return;
    const now = Date.now();
    const need = [...new Set(posts.map(p => p.image_url).filter(iu => isPath(iu) && !inFlight.current.has(iu) && !(signed[iu] && signed[iu].exp - 300e3 > now)))];
    if (!need.length) return;
    need.forEach(p => inFlight.current.add(p));
    (async () => {
      const entries = await Promise.all(need.map(async path => [path, await signGroupImage(path, t).catch(() => null)]));
      need.forEach(p => inFlight.current.delete(p));
      if (!alive.current) return;
      const ok = entries.filter(([, v]) => v);
      if (ok.length) setSigned(prev => {
        const next = { ...prev };
        for (const [k, v] of ok) next[k] = { url: v, exp: Date.now() + 3600e3 };
        return next;
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, token, tick]);
  useEffect(() => { const id = setInterval(() => setTick(x => x + 1), 3e5); return () => clearInterval(id); }, []);
  // ★ Every branch goes through safeMediaSrc — `image_url` is author-editable text, and an
  // off-host URL here would be a tracking pixel aimed at every member (the GroupDetail scar).
  return (post) => {
    if (post._localImage) return safeMediaSrc(post._localImage);
    const iu = post.image_url;
    if (!iu) return null;
    if (!isPath(iu)) return safeMediaSrc(iu);
    const e = signed[iu];
    return e && e.exp > Date.now() ? safeMediaSrc(e.url) : null;
  };
}

// Long-press helper: 420ms hold opens the action sheet. Moving more than 10px is a scroll, not a
// hold. Every gesture with an onTouchEnd also handles onTouchCancel (the stuck-swipe rule).
function useLongPress(onLong) {
  const t = useRef(null), start = useRef(null), fired = useRef(false), swallowUntil = useRef(0);
  const clear = () => { if (t.current) { clearTimeout(t.current); t.current = null; } };
  return {
    onTouchStart: (e) => {
      fired.current = false;
      const p = e.touches?.[0]; start.current = p ? { x: p.clientX, y: p.clientY } : null;
      clear(); t.current = setTimeout(() => { fired.current = true; haptic("tap"); onLong(); }, 420);
    },
    onTouchMove: (e) => {
      const p = e.touches?.[0];
      if (p && start.current && (Math.abs(p.clientX - start.current.x) > 10 || Math.abs(p.clientY - start.current.y) > 10)) clear();
    },
    // React's touch listeners are passive, so preventDefault cannot stop the click that follows a
    // hold. Swallow clicks inside the bubble for 450ms after a long-press instead.
    onTouchEnd: () => { clear(); if (fired.current) swallowUntil.current = Date.now() + 450; },
    onClickCapture: (e) => { if (Date.now() < swallowUntil.current) { e.stopPropagation(); e.preventDefault(); } },
    onTouchCancel: () => { clear(); },
    onContextMenu: (e) => { e.preventDefault(); onLong(); },
  };
}

function Bubble({ m, mine, author, showAuthor, showAvatar, C, imgSrc, replyTo, replyAuthor, currentUserId, onOpenActions, onReact, onOpenProfile, onJump }) {
  const press = useLongPress(() => onOpenActions(m));
  const ink = mine ? C.onPrimary : C.text;
  const bg = mine ? C.primary : (C.card || C.tabBg || C.surface);
  const counts = {};
  // A legacy row can hold reactions as a JSON array; treat anything that is not a plain object as none.
  const rx = m.reactions && typeof m.reactions === "object" && !Array.isArray(m.reactions) ? m.reactions : {};
  for (const v of Object.values(rx)) if (typeof v === "string") counts[v] = (counts[v] || 0) + 1;
  const myReaction = rx[currentUserId];
  const hasText = !!String(m.caption || "").trim();
  return (
    <div data-group-msg={m.id} style={{ display:"flex", justifyContent: mine ? "flex-end" : "flex-start", gap:8, alignItems:"flex-end" }}>
      {!mine && (
        <div style={{ width:28, flexShrink:0 }}>
          {showAvatar && <Avatar user={author || { name:"?" }} size={28} C={C} onClick={() => author && onOpenProfile?.(author.id)}/>}
        </div>
      )}
      <div style={{ maxWidth:"78%", display:"flex", flexDirection:"column", alignItems: mine ? "flex-end" : "flex-start" }}>
        {!mine && showAuthor && <div style={{ fontSize:11, fontWeight:700, color:C.sub, margin:"0 0 3px 10px" }}>{author?.name || author?.username || "Member"}</div>}
        <div {...press} data-bubble style={{ background:bg, color:ink, borderRadius:16, borderBottomRightRadius: mine ? 5 : 16, borderBottomLeftRadius: mine ? 16 : 5,
          padding: m.image_url && !hasText && !m.workout ? 4 : "8px 12px", fontSize:14, lineHeight:1.45, whiteSpace:"pre-wrap", wordBreak:"break-word",
          opacity: m._tmp ? 0.6 : 1, WebkitTouchCallout:"none", userSelect:"none", cursor:"default" }}>
          {replyTo !== undefined && (
            <button onClick={() => replyTo && onJump(replyTo.id)} data-reply-quote
              style={{ display:"block", width:"100%", textAlign:"left", background: mine ? "rgba(255,255,255,0.16)" : (C.bg || "transparent"), color:ink,
                border:"none", borderLeft:`3px solid ${mine ? C.onPrimary : C.accentInk || C.text}`, borderRadius:8, padding:"5px 8px", marginBottom:6, fontFamily:F, cursor:"pointer" }}>
              <div style={{ fontSize:11, fontWeight:700, opacity:0.85 }}>{replyTo ? (replyAuthor?.name || replyAuthor?.username || "Member") : ""}</div>
              <div style={{ fontSize:12, opacity:0.8, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{replyTo ? (groupPreview(replyTo) || "Message") : "Original message"}</div>
            </button>
          )}
          {m.image_url && (
            imgSrc
              ? <img src={safeMediaSrc(imgSrc)} alt="" loading="lazy" decoding="async" style={{ display:"block", width:"100%", maxWidth:260, maxHeight:320, objectFit:"cover", borderRadius:12, marginBottom: hasText ? 6 : 0 }}/>
              : <div style={{ width:220, height:160, borderRadius:12, background:C.divider, marginBottom: hasText ? 6 : 0 }}/>
          )}
          {m.workout && (mine
            // ★ Your own bubble is C.primary (near-white on dark themes); HrStat and the PR trophy
            // paint C.red/C.sub/C.gold, measured 1.5-2.6:1 there. The card sits on its own surface tile.
            ? <div style={{ background:C.surface, borderRadius:12, padding:"8px 10px", margin:"-2px -6px" }}><WorkoutBubble w={m.workout} C={C} ink={C.text}/></div>
            : <WorkoutBubble w={m.workout} C={C} ink={ink}/>)}
          {hasText && (
            <div style={{ marginTop: m.workout ? 8 : 0, padding: m.image_url && !m.workout ? "2px 8px 4px" : 0 }}>
              <SharedPostLink text={m.caption} C={C} ink={ink} tile={mine ? "rgba(255,255,255,0.16)" : (C.bg || "transparent")}/>
            </div>
          )}
        </div>
        {Object.keys(counts).length > 0 && (
          <div style={{ display:"flex", gap:4, marginTop:3, flexWrap:"wrap", justifyContent: mine ? "flex-end" : "flex-start" }}>
            {Object.entries(counts).map(([emoji, n]) => (
              <button key={emoji} onClick={() => onReact(m, myReaction === emoji ? null : emoji)} data-reaction-chip={emoji}
                aria-label={`${emoji} ${n}${myReaction === emoji ? ", yours. Tap to remove" : ". Tap to react"}`}
                style={{ display:"inline-flex", alignItems:"center", gap:3, background: myReaction === emoji ? C.accentSoft || C.divider : C.surface,
                  border:`1px solid ${myReaction === emoji ? (C.accentInk || C.text) : C.border}`, borderRadius:12, padding:"1px 7px", fontSize:12, color:C.text, cursor:"pointer", fontFamily:F }}>
                {emoji}{n > 1 && <span style={{ fontSize:11, fontWeight:700 }}>{n}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function GroupChatView({ groupId, store, setStore, currentUserId, token, C, onBack, onRead, onOpenProfile }) {
  const g = (store.groups || []).find(x => x.id === groupId);
  const [msgs, setMsgs] = useState(null);      // ascending; null = loading
  // Typed text survives leaving the chat (opening a member's profile closes it) for this app run.
  const [draft, setDraft] = useState(() => _groupDrafts.get(groupId) || "");
  useEffect(() => { if (draft) _groupDrafts.set(groupId, draft); else _groupDrafts.delete(groupId); }, [draft, groupId]);
  const [img, setImg] = useState(null);         // data URL of a picked photo
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [actions, setActions] = useState(null); // message whose long-press sheet is open
  const [editing, setEditing] = useState(null); // message being edited
  const [showAttach, setShowAttach] = useState(false);
  const [showWorkoutPicker, setShowWorkoutPicker] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [readState, setReadState] = useState([]);
  const fileRef = useRef(null);
  const bottomRef = useRef(null);
  const listRef = useRef(null);
  const lastReadSent = useRef(0);
  // ★ A POLL THAT STARTED BEFORE A LOCAL CHANGE MUST NOT OVERWRITE IT. Without this, a refetch
  // already in flight when you reacted, deleted or sent put the old state back for one cycle
  // (a deleted message reappeared, a reaction flipped back). Stamp every local change; a fetch
  // that began earlier is dropped and the next poll picks up the server's copy.
  const localChangeAt = useRef(0);
  const touch = () => { localChangeAt.current = Date.now(); };
  const blocked = store.blockedUsers || [];
  const userById = useCallback((id) => (store.users || []).find(u => u.id === id), [store.users]);
  // Temp rows carry image_url "local" (a preview, not a storage path) and are never signed.
  const signable = useMemo(() => (msgs || []).filter(x => !x._tmp), [msgs]);
  const resolveImg = useSignedImages(signable, token);

  const load = useCallback(async () => {
    if (!UUID_RE.test(String(groupId))) { setMsgs([]); return; }
    const started = Date.now();
    try {
      const rows = await q(`group_posts?group_id=eq.${groupId}&select=*&order=created_at.desc&limit=200`, {}, token);
      if (Array.isArray(rows) && localChangeAt.current < started) {
        const asc = rows.slice().reverse();
        setMsgs(prev => {
          const temps = (prev || []).filter(x => x._tmp);
          // Keep a local photo preview until the server copy is signed, so a just-sent photo
          // never flashes to an empty box.
          const local = new Map((prev || []).filter(x => x._localImage).map(x => [x.id, x._localImage]));
          const ids = new Set(asc.map(r => r.id));
          return [...asc.map(r => local.has(r.id) ? { ...r, _localImage: local.get(r.id) } : r), ...temps.filter(t => !ids.has(t.id))];
        });
        const newest = asc.length ? new Date(asc[asc.length - 1].created_at).getTime() : 0;
        if (newest > lastReadSent.current || lastReadSent.current === 0) {
          lastReadSent.current = Math.max(newest, 1);
          // The server stamps the time (mark_group_read): a phone clock that runs behind or ahead
          // would otherwise leave shown messages unread, or mark unarrived ones read.
          rpcR("mark_group_read", { p_group: groupId }, token).then(() => onRead && onRead()).catch(() => {});
        }
      }
      rpcR("group_read_state", { p_group: groupId }, token).then(r => Array.isArray(r) && setReadState(r)).catch(() => {});
    } catch (e) { setMsgs(m => (m === null ? [] : m)); }
  }, [groupId, token, currentUserId, onRead]);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  const visible = useMemo(() => (msgs || []).filter(m => !blocked.includes(m.user_id)), [msgs, blocked]);
  const lastLen = useRef(0);
  useEffect(() => {
    if (visible.length !== lastLen.current) { lastLen.current = visible.length; bottomRef.current?.scrollIntoView({ block:"end" }); }
  }, [visible.length]);

  const jumpTo = (id) => {
    const el = listRef.current?.querySelector(`[data-group-msg="${id}"]`);
    if (el) { el.scrollIntoView({ block:"center", behavior:"smooth" }); el.animate?.([{ opacity:0.4 }, { opacity:1 }], { duration:600 }); }
  };

  async function send() {
    const text = draft.trim();
    if ((!text && !img) || sending || !g) return;
    setSending(true);
    const reply = replyTo;
    const tmp = { id: "tmp_" + Date.now(), group_id: groupId, user_id: currentUserId, type: img ? "photo" : "text", caption: text,
      image_url: img ? "local" : null, _localImage: img, reply_to: reply?.id || null, reactions: {}, created_at: new Date().toISOString(), _tmp: true };
    touch();
    setMsgs(m => [...(m || []), tmp]);
    const pickedImg = img;
    setDraft(""); setImg(null); setReplyTo(null);
    let imageUrl = null;
    // ★ A client-minted id lets a failed send ask "did it land anyway?" before deleting the photo.
    // A POST can time out after the row was written; deleting the file then left a live message
    // pointing at a deleted image for every member.
    const newId = asUuidOrNull(globalThis.crypto?.randomUUID?.()) || null;
    try {
      if (pickedImg) {
        imageUrl = await uploadGroupImage(pickedImg, tokNow(token), groupId);
        if (!imageUrl) throw new Error("upload failed");
      }
      const res = await q("group_posts", { method:"POST", body: JSON.stringify({
        ...(newId ? { id: newId } : {}), group_id: groupId, user_id: currentUserId, type: pickedImg ? "photo" : "text", caption: text,
        image_url: imageUrl, ...(reply?.id && UUID_RE.test(reply.id) ? { reply_to: reply.id } : {}) }) }, token);
      const row = Array.isArray(res) ? res[0] : res;
      if (!row) throw new Error("no row");
      touch();
      // A refetch may already have brought this row in; swap the temp for it without duplicating.
      setMsgs(m => {
        const list = (m || []).filter(x => x.id !== row.id);
        return list.map(x => x.id === tmp.id ? { ...row, _localImage: pickedImg || undefined } : x);
      });
      haptic("light");
    } catch (e) {
      // Did the row land even though the reply failed? Then it was sent: keep it and its photo.
      if (newId) {
        const landed = await q(`group_posts?id=eq.${newId}&select=*`, {}, token).catch(() => null);
        const row = Array.isArray(landed) ? landed[0] : null;
        if (row) {
          touch();
          setMsgs(m => (m || []).filter(x => x.id !== row.id).map(x => x.id === tmp.id ? { ...row, _localImage: pickedImg || undefined } : x));
          setSending(false);
          return;
        }
      }
      // The photo uploaded but the message did not: remove the orphaned file.
      if (imageUrl) deleteGroupImage(imageUrl, tokNow(token));
      touch();
      setMsgs(m => (m || []).filter(x => x.id !== tmp.id));
      setDraft(text); setImg(pickedImg); setReplyTo(reply);
      toast(pickedImg ? "Couldn't send the photo — check connection" : "Couldn't send — check connection", "error");
    }
    setSending(false);
  }

  async function react(m, emoji) {
    if (!m || m._tmp) return;
    const prev = m.reactions || {};
    const next = { ...prev };
    if (emoji) next[currentUserId] = emoji; else delete next[currentUserId];
    touch();
    setMsgs(list => (list || []).map(x => x.id === m.id ? { ...x, reactions: next } : x));
    try {
      const r = await rpcR("react_group_post", { p_post: m.id, p_emoji: emoji }, token);
      if (r && typeof r === "object" && !Array.isArray(r)) setMsgs(list => (list || []).map(x => x.id === m.id ? { ...x, reactions: r } : x));
    } catch (e) {
      setMsgs(list => (list || []).map(x => x.id === m.id ? { ...x, reactions: prev } : x));
      toast("Couldn't save reaction", "error");
    }
  }

  async function saveEdit(m, text) {
    const t = text.trim();
    setEditing(null);
    if (!t || t === String(m.caption || "").trim()) return;
    const before = m.caption;
    touch();
    setMsgs(list => (list || []).map(x => x.id === m.id ? { ...x, caption: t } : x));
    try {
      const rows = await q(`group_posts?id=eq.${m.id}`, { method:"PATCH", body: JSON.stringify({ caption: t }) }, token);
      if (Array.isArray(rows) && rows.length === 0) throw new Error("not saved");
    } catch (e) {
      touch();
      setMsgs(list => (list || []).map(x => x.id === m.id ? { ...x, caption: before } : x));
      toast("Couldn't save the edit — check connection", "error");
    }
  }

  async function del(m) {
    try {
      // Row first, photo second, and only if the row really died (the delete-ordering rule).
      const rows = await q(`group_posts?id=eq.${m.id}`, { method:"DELETE" }, token);
      if (Array.isArray(rows) && rows.length === 0) throw new Error("not deleted");
      if (m.image_url && !/^https?:/i.test(m.image_url)) deleteGroupImage(m.image_url, tokNow(token));
      touch();
      setMsgs(list => (list || []).filter(x => x.id !== m.id));
    } catch (e) { toast("Couldn't delete — check connection", "error"); }
  }

  async function shareWorkout(sess, caption) {
    setShowWorkoutPicker(false);
    const workoutData = postWorkoutPayload(sess.exercises, store.prs, sess.prNames || null, sess.unit || "lbs");
    const gcid = asUuidOrNull(sess.sid);
    try {
      // Already shared here (usually from the finish sheet)? An upsert would silently rewrite that
      // old message's caption. Jump to it instead.
      if (gcid) {
        const had = await q(`group_posts?group_id=eq.${groupId}&client_id=eq.${gcid}&select=id`, {}, token).catch(() => null);
        const hit = Array.isArray(had) ? had[0] : null;
        if (hit) { jumpTo(hit.id); toast("You already shared this workout here", "info"); return; }
      }
      const res = await q(`group_posts${gcid ? "?on_conflict=group_id,client_id" : ""}`, {
        method:"POST", headers_extra: gcid ? { Prefer:"resolution=merge-duplicates,return=representation" } : undefined,
        body: JSON.stringify({ group_id: groupId, user_id: currentUserId, type:"workout", caption: caption.trim(), ...(gcid ? { client_id: gcid } : {}),
          workout: { ...workoutData, name: sess.dayName, duration: sess.duration, ...(sess.hrSummary ? { hrSummary: sess.hrSummary } : {}) } }) }, token);
      const row = Array.isArray(res) ? res[0] : res;
      if (!row) throw new Error("no row");
      touch();
      setMsgs(list => [...(list || []).filter(x => x.id !== row.id), row]);
      haptic("light");
    } catch (e) { toast("Couldn't share — try again", "error"); }
  }

  // "Seen by": members (not me) whose read position is at or after my last message.
  const seenLine = useMemo(() => {
    const mineIdx = visible.reduce((acc, m, i) => (m.user_id === currentUserId && !m._tmp ? i : acc), -1);
    if (mineIdx < 0 || mineIdx !== visible.length - 1) return null;
    const at = new Date(visible[mineIdx].created_at).getTime();
    const others = (g?.members || []).filter(id => id !== currentUserId);
    const seen = readState.filter(r => r.user_id !== currentUserId && others.includes(r.user_id) && r.last_read_at && new Date(r.last_read_at).getTime() >= at);
    if (!seen.length) return "Sent";
    if (seen.length === others.length && others.length > 1) return "Seen by everyone";
    return "Seen by " + seen.map(r => { const u = userById(r.user_id); return (u?.name || u?.username || "Member").split(" ")[0]; }).join(", ");
  }, [visible, readState, g?.members, currentUserId, userById]);

  // A group you were JUST added to (a push, or the inbox) may not be in store.groups until the
  // next full refresh — fetch it rather than calling it unavailable.
  const [lookup, setLookup] = useState(g ? "done" : "pending");
  useEffect(() => {
    if (g || !UUID_RE.test(String(groupId))) { setLookup("done"); return; }
    let cancelled = false;
    q(`groups?id=eq.${groupId}&select=*`, {}, token).then(rows => {
      if (cancelled) return;
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row) setStore(p => ({ ...p, groups: [...(p.groups || []).filter(x => x.id !== row.id), groupFromRow(row)] }));
      setLookup("done");
    }).catch(() => { if (!cancelled) setLookup("done"); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, !!g]);

  if (!g) {
    if (lookup === "pending") return <div style={{ flex:1, padding:40 }}><Spinner C={C}/></div>;
    return (
      <div style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:12, color:C.sub, fontFamily:F }}>
        <div>This group isn't available any more.</div>
        <button onClick={onBack} style={{ background:"none", border:`1px solid ${C.border}`, color:C.text, borderRadius:10, padding:"8px 16px", fontFamily:F, cursor:"pointer" }}>Back</button>
      </div>
    );
  }
  const memberCount = (g.members || []).length;
  const byId = new Map((msgs || []).map(m => [m.id, m]));

  return (
    <div style={{ flex:1, display:"flex", flexDirection:"column", minHeight:0, paddingBottom:"var(--seshd-kb, 0px)", transition:"padding-bottom 250ms cubic-bezier(0.32, 0.72, 0, 1)" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"calc(env(safe-area-inset-top) + 10px) 14px 10px", borderBottom:`1px solid ${C.divider}`, flexShrink:0 }}>
        <button onClick={onBack} aria-label="Back" style={{ fontSize:20, color:C.text, background:"none", border:"none", cursor:"pointer", padding:"12px 14px 12px 6px" }}>‹</button>
        <button onClick={() => setShowInfo(true)} aria-label={`${g.name || "Group"}, group info`} data-group-header
          style={{ flex:1, minWidth:0, display:"flex", alignItems:"center", gap:10, background:"none", border:"none", padding:0, cursor:"pointer", textAlign:"left", fontFamily:F }}>
          <GroupAvatar group={g} store={store} currentUserId={currentUserId} size={34} C={C}/>
          <div style={{ minWidth:0 }}>
            <div style={{ fontSize:15, fontWeight:700, color:C.text, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{g.name}</div>
            <div style={{ fontSize:11, color:C.sub }}>{memberCount} member{memberCount === 1 ? "" : "s"} · tap for info</div>
          </div>
        </button>
      </div>

      <div ref={listRef} style={{ flex:1, overflowY:"auto", padding:"12px 12px", display:"flex", flexDirection:"column", gap:6 }}>
        {msgs === null && <div style={{ padding:24 }}><Spinner C={C}/></div>}
        {msgs !== null && visible.length === 0 && (
          <div style={{ textAlign:"center", color:C.sub, fontSize:13, padding:"40px 24px", lineHeight:1.6 }}>
            <div style={{ fontSize:15, fontWeight:700, color:C.text, marginBottom:4 }}>{g.name}</div>
            {g.description?.trim() ? <div style={{ marginBottom:8 }}>{g.description.trim()}</div> : null}
            Say hi, or share a workout with the group.
          </div>
        )}
        {visible.map((m, i) => {
          const prev = visible[i - 1];
          const gap = !prev || (new Date(m.created_at) - new Date(prev.created_at) > 20 * 60000);
          const mine = m.user_id === currentUserId;
          const showAuthor = !mine && (gap || prev.user_id !== m.user_id);
          // Instagram puts the avatar on the LAST bubble of a run, the name on the first.
          const next = visible[i + 1];
          const nextGap = !next || (new Date(next.created_at) - new Date(m.created_at) > 20 * 60000);
          const showAvatar = !mine && (nextGap || next.user_id !== m.user_id);
          const rt = m.reply_to ? (byId.get(m.reply_to) || null) : undefined;
          return (
            <div key={m.id}>
              {gap && <div style={{ textAlign:"center", fontSize:10, color:C.sub, margin:"8px 0 4px" }}>{fmtMsgTime(m.created_at)}</div>}
              <Bubble m={m} mine={mine} author={userById(m.user_id)} showAuthor={showAuthor} showAvatar={showAvatar} C={C} imgSrc={resolveImg(m)}
                replyTo={rt} replyAuthor={rt ? userById(rt.user_id) : null} currentUserId={currentUserId}
                onOpenActions={setActions} onReact={react} onOpenProfile={onOpenProfile} onJump={jumpTo}/>
            </div>
          );
        })}
        {seenLine && <div data-seen-line style={{ textAlign:"right", fontSize:10, fontWeight:600, color:C.sub, marginTop:2, paddingRight:4 }}>{seenLine}</div>}
        <div ref={bottomRef}/>
      </div>

      {/* Composer */}
      <div style={{ borderTop:`1px solid ${C.divider}`, background:C.bg, flexShrink:0, padding:"8px 12px calc(env(safe-area-inset-bottom) + 10px)" }}>
        {replyTo && (
          <div data-reply-banner style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8, padding:"6px 10px", borderRadius:10, background:C.surface, borderLeft:`3px solid ${C.accentInk || C.text}` }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:11, fontWeight:700, color:C.sub }}>Replying to {(userById(replyTo.user_id)?.name || "Member").split(" ")[0]}</div>
              <div style={{ fontSize:12, color:C.text, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{groupPreview(replyTo) || "Message"}</div>
            </div>
            <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" style={{ background:"none", border:"none", color:C.sub, fontSize:18, cursor:"pointer", padding:"4px 6px" }}>×</button>
          </div>
        )}
        {img && (
          <div style={{ position:"relative", width:84, height:84, marginBottom:8 }}>
            <img src={img} alt="Photo to send" style={{ width:84, height:84, objectFit:"cover", borderRadius:12 }}/>
            <button onClick={() => setImg(null)} aria-label="Remove photo" style={{ position:"absolute", top:-6, right:-6, width:24, height:24, borderRadius:"50%", background:"rgba(0,0,0,0.7)", color:"#fff", border:"none", cursor:"pointer", fontSize:14 }}>×</button>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" style={{ display:"none" }} onChange={e => {
          const f = e.target.files[0]; e.target.value = ""; if (!f) return;
          const r = new FileReader(); r.onload = ev => setImg(ev.target.result); r.readAsDataURL(f);
        }}/>
        <div style={{ display:"flex", gap:8, alignItems:"flex-end" }}>
          <button onClick={() => setShowAttach(true)} aria-label="Add photo or workout" data-attach
            style={{ width:40, height:40, borderRadius:20, border:`1px solid ${C.border}`, background:"transparent", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            <Icon name="plus" size={18} color={C.text}/>
          </button>
          <input value={draft} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder={img ? "Add a caption…" : `Message ${g.name}…`} enterKeyHint="send" aria-label="Message"
            style={{ flex:1, minWidth:0, padding:"11px 14px", borderRadius:22, border:`1px solid ${C.border}`, background:C.card || "transparent", color:C.text, fontSize:15, outline:"none", fontFamily:F }}/>
          <button onClick={send} disabled={(!draft.trim() && !img) || sending} aria-label="Send"
            style={{ width:40, height:40, borderRadius:20, border:"none", background:(draft.trim() || img) ? C.primary : C.divider, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={(draft.trim() || img) ? C.onPrimary : C.sub} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
          </button>
        </div>
      </div>

      {/* + menu */}
      <Sheet open={showAttach} onClose={() => setShowAttach(false)} z={600} dragHandle
        panelStyle={{ background:C.bg, borderRadius:"18px 18px 0 0", borderTop:`1px solid ${C.overlayEdge}`, padding:"6px 14px calc(env(safe-area-inset-bottom) + 14px)", fontFamily:F }}>
        {showAttach && (
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            <button onClick={() => { setShowAttach(false); fileRef.current?.click(); }} style={sheetBtn(C)}><Icon name="image" size={18} color={C.text}/> Photo</button>
            <button onClick={() => { setShowAttach(false); setShowWorkoutPicker(true); }} style={sheetBtn(C)}><Icon name="dumbbell" size={18} color={C.text}/> Share a workout</button>
          </div>
        )}
      </Sheet>

      {/* Long-press actions */}
      <Sheet open={!!actions} onClose={() => setActions(null)} z={600} dragHandle
        panelStyle={{ background:C.bg, borderRadius:"18px 18px 0 0", borderTop:`1px solid ${C.overlayEdge}`, padding:"6px 14px calc(env(safe-area-inset-bottom) + 14px)", fontFamily:F }}>
        {actions && (() => {
          const m = actions, mine = m.user_id === currentUserId, mineR = (m.reactions || {})[currentUserId];
          const close = () => setActions(null);
          return (
            <div data-msg-actions>
              <div style={{ display:"flex", justifyContent:"space-between", gap:6, marginBottom:12 }}>
                {GROUP_REACTIONS.map(e => (
                  <button key={e} onClick={() => { close(); react(m, mineR === e ? null : e); }} aria-label={`React ${e}`} data-react={e}
                    style={{ flex:1, height:46, fontSize:22, borderRadius:14, border:`1px solid ${mineR === e ? (C.accentInk || C.text) : C.border}`, background: mineR === e ? (C.accentSoft || C.divider) : C.surface, cursor:"pointer" }}>{e}</button>
                ))}
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                <button onClick={() => { close(); setReplyTo(m); }} style={sheetBtn(C)}>Reply</button>
                {String(m.caption || "").trim() && (
                  <button onClick={() => { close(); try { navigator.clipboard?.writeText(m.caption); toast("Copied", "success"); } catch (e) {} }} style={sheetBtn(C)}>Copy text</button>
                )}
                {mine && m.type !== "workout" && String(m.caption || "").trim() && (
                  <button onClick={() => { close(); setEditing({ m, text: m.caption || "" }); }} style={sheetBtn(C)}>Edit</button>
                )}
                {mine ? (
                  <button onClick={() => { close(); confirmAction({ title:"Delete this message?", message:"It's removed for everyone in the group.", confirmLabel:"Delete", destructive:true, onConfirm: () => del(m) }); }}
                    style={{ ...sheetBtn(C), color:C.red }}>Delete</button>
                ) : (
                  <button onClick={() => { close(); reportContent({ type:"group_post", id:m.id, reportedUserId:m.user_id, label:"message" }); }}
                    style={{ ...sheetBtn(C), color:C.red }}>Report</button>
                )}
              </div>
            </div>
          );
        })()}
      </Sheet>

      {/* Edit a message */}
      <Sheet open={!!editing} onClose={() => setEditing(null)} z={610}
        panelStyle={{ background:C.bg, borderRadius:"18px 18px 0 0", borderTop:`1px solid ${C.overlayEdge}`, padding:"14px 14px calc(env(safe-area-inset-bottom) + 14px)", fontFamily:F }}>
        {editing && (
          <div>
            <div style={{ fontSize:14, fontWeight:700, color:C.text, marginBottom:10 }}>Edit message</div>
            <textarea value={editing.text} onChange={e => setEditing(x => ({ ...x, text: e.target.value }))} rows={3} autoFocus aria-label="Edit message"
              style={{ width:"100%", boxSizing:"border-box", padding:"10px 12px", borderRadius:12, border:`1px solid ${C.border}`, background:C.surface, color:C.text, fontSize:15, outline:"none", fontFamily:F, resize:"none" }}/>
            <div style={{ display:"flex", gap:8, marginTop:10 }}>
              <button onClick={() => setEditing(null)} style={{ ...sheetBtn(C), flex:1, justifyContent:"center" }}>Cancel</button>
              <button onClick={() => saveEdit(editing.m, editing.text)} style={{ ...sheetBtn(C), flex:1, justifyContent:"center", background:C.primary, color:C.onPrimary, border:"none" }}>Save</button>
            </div>
          </div>
        )}
      </Sheet>

      <WorkoutPicker open={showWorkoutPicker} onClose={() => setShowWorkoutPicker(false)} store={store} C={C} onPick={shareWorkout}/>
      <GroupInfoSheet open={showInfo} onClose={() => setShowInfo(false)} g={g} store={store} setStore={setStore}
        currentUserId={currentUserId} token={token} C={C} onOpenProfile={onOpenProfile} onLeft={onBack} onMuteChange={onRead}/>
    </div>
  );
}

function sheetBtn(C) {
  return { width:"100%", padding:"14px", background:C.surface, border:`1px solid ${C.border}`, borderRadius:12, fontSize:15, fontWeight:600,
    color:C.text, cursor:"pointer", fontFamily:F, display:"flex", alignItems:"center", gap:10, textAlign:"left" };
}

function WorkoutPicker({ open, onClose, store, C, onPick }) {
  const [caption, setCaption] = useState("");
  const recents = useMemo(() => {
    if (!open) return [];
    const prBy = prsBySession(store.history);
    return Object.entries(store.history || {}).sort(([a], [b]) => b.localeCompare(a))
      .flatMap(([d, s]) => Object.entries(s).map(([sid, sess]) => ({ ...sess, sid, date: d, prNames: prBy.get(sid)?.names || new Set() })))
      .slice(0, 10);
  }, [open, store.history]);
  useEffect(() => { if (open) setCaption(""); }, [open]);
  return (
    <Sheet open={open} onClose={onClose} z={600} dragHandle
      panelStyle={{ background:C.bg, borderRadius:"18px 18px 0 0", borderTop:`1px solid ${C.overlayEdge}`, maxHeight:"80dvh", padding:"6px 14px calc(env(safe-area-inset-bottom) + 14px)", fontFamily:F }}>
      {open && (
        <div>
          <div style={{ fontSize:15, fontWeight:700, color:C.text, marginBottom:10 }}>Share a workout</div>
          {recents.length === 0 ? (
            <div style={{ textAlign:"center", padding:"30px 10px", color:C.sub, fontSize:13 }}>Finish a workout first, then share it here.</div>
          ) : (
            <>
              <input value={caption} onChange={e => setCaption(e.target.value.slice(0, 280))} placeholder="Add a message (optional)" aria-label="Message with the workout"
                style={{ width:"100%", boxSizing:"border-box", padding:"10px 12px", borderRadius:12, border:`1px solid ${C.border}`, background:C.surface, color:C.text, fontSize:14, outline:"none", fontFamily:F, marginBottom:10 }}/>
              {recents.map((sess, i) => {
                const done = (sess.exercises || []).reduce((a, ex) => a + workingDone(ex.sets).length, 0);
                const vol = sessionVolume(sess);
                return (
                  <button key={i} data-workout-option onClick={() => onPick(sess, caption)}
                    style={{ width:"100%", textAlign:"left", padding:"12px 14px", border:`1px solid ${C.border}`, borderRadius:12, marginBottom:8, cursor:"pointer", background:C.surface, fontFamily:F, color:C.text, display:"flex", alignItems:"flex-start", gap:10 }}>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:14, fontWeight:700 }}>{sess.dayName}</div>
                      <div style={{ fontSize:11, color:C.sub, marginTop:2 }}>
                        {dateFromKey(sess.date).toLocaleDateString("en", { weekday:"short", month:"short", day:"numeric" })} · {fmtTime(sess.duration || 0)} · {done} set{done === 1 ? "" : "s"}
                        {sess.hrSummary?.avg ? <span style={{ color:C.red, fontWeight:600 }}>{hrInline(sess.hrSummary)}</span> : null}
                      </div>
                    </div>
                    <div style={{ fontSize:13, fontWeight:700, fontFamily:MONO, flexShrink:0 }}>{Math.round(vol).toLocaleString()}</div>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

// Pick people you follow. Used by "New group" and "Add people".
export function PeoplePicker({ people, selected, onToggle, C }) {
  const [qText, setQText] = useState("");
  const list = useMemo(() => {
    const s = qText.trim().toLowerCase();
    return s ? people.filter(u => (u.name || "").toLowerCase().includes(s) || (u.username || "").toLowerCase().includes(s)) : people;
  }, [people, qText]);
  return (
    <div>
      <input value={qText} onChange={e => setQText(e.target.value)} placeholder="Search friends…" aria-label="Search people"
        style={{ width:"100%", boxSizing:"border-box", padding:"10px 14px", borderRadius:12, border:`1px solid ${C.border}`, background:C.surface, color:C.text, fontSize:15, outline:"none", fontFamily:F, marginBottom:8 }}/>
      {people.length === 0 && <div style={{ padding:"18px 6px", color:C.sub, fontSize:13, lineHeight:1.5 }}>You can add people who follow you back. When you and someone follow each other, they'll show up here.</div>}
      {list.map(u => {
        const on = selected.includes(u.id);
        return (
          <button key={u.id} onClick={() => onToggle(u.id)} role="checkbox" aria-checked={on} data-person={u.username || u.id}
            style={{ width:"100%", display:"flex", alignItems:"center", gap:12, padding:"9px 4px", background:"none", border:"none", cursor:"pointer", fontFamily:F, textAlign:"left" }}>
            <Avatar user={u} size={40} C={C}/>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:14, fontWeight:600, color:C.text }}>{u.name || u.username}</div>
              {u.username && <div style={{ fontSize:12, color:C.sub }}>@{u.username}</div>}
            </div>
            <span style={{ width:22, height:22, borderRadius:"50%", border:`2px solid ${on ? C.primary : C.border}`, background: on ? C.primary : "transparent", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
              {on && <Icon name="check" size={13} color={C.onPrimary} strokeWidth={3}/>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function errText(e, fallback) {
  const msg = String(e?.message || "");
  if (/only add people/i.test(msg)) return "You can only add people who follow you back";
  if (/can't add that person/i.test(msg)) return "You can't add that person";
  if (/remove other members|creator can remove/i.test(msg)) return "Only the group's creator can remove people";
  return fallback;
}

function GroupInfoSheet({ open, onClose, g, store, setStore, currentUserId, token, C, onOpenProfile, onLeft, onMuteChange }) {
  const [name, setName] = useState(g.name || "");
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState([]);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(g.name || ""); setAdding(false); setPicked([]);
    q(`group_member_state?group_id=eq.${g.id}&user_id=eq.${currentUserId}&select=muted`, {}, token)
      .then(r => setMuted(!!(Array.isArray(r) && r[0]?.muted))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, g.id]);
  const members = (g.members || []).map(id => (store.users || []).find(u => u.id === id) || { id, name:"Member" });
  const isCreator = g.createdBy === currentUserId;
  const addable = addablePeople(store, currentUserId, g.members || []);
  const setGroup = (patch) => setStore(p => ({ ...p, groups: (p.groups || []).map(x => x.id === g.id ? { ...x, ...patch } : x) }));

  async function rename() {
    const n = name.trim();
    if (!n) { setName(g.name || ""); return; }
    if (n === g.name) return;
    const before = g.name;
    setGroup({ name: n });
    try {
      const rows = await q(`groups?id=eq.${g.id}`, { method:"PATCH", body: JSON.stringify({ name: n }) }, token);
      if (Array.isArray(rows) && rows.length === 0) throw new Error("not saved");
      toast("Group renamed", "success");
    } catch (e) { setGroup({ name: before }); setName(before); toast("Couldn't rename — check connection", "error"); }
  }
  // ★ MEMBERSHIP IS CHANGED ON THE SERVER'S ROW, NEVER BY SENDING THIS PHONE'S LIST. The phone's
  // copy of member_ids can be stale (someone else added or left since the last refresh), and a
  // whole-array PATCH then silently kicked or re-added people, or was refused as a "removal".
  // The RPCs lock the row and return the true list, which replaces ours.
  async function addPeople() {
    if (!picked.length) return;
    const before = g.members || [];
    const add = picked.filter(id => !before.includes(id));
    setGroup({ members: [...before, ...add] });
    setAdding(false); setPicked([]);
    try {
      const ids = await rpcR("add_group_members", { p_group: g.id, p_ids: add }, token);
      if (!Array.isArray(ids)) throw new Error("not saved");
      setGroup({ members: ids });
      toast(add.length === 1 ? "Added to the group" : `Added ${add.length} people`, "success");
    } catch (e) { setGroup({ members: before }); toast(errText(e, "Couldn't add — check connection"), "error"); }
  }
  async function removeMember(u) {
    const before = g.members || [];
    setGroup({ members: before.filter(id => id !== u.id) });
    try {
      const ids = await rpcR("remove_group_member", { p_group: g.id, p_user: u.id }, token);
      if (!Array.isArray(ids)) throw new Error("not saved");
      setGroup({ members: ids });
    } catch (e) { setGroup({ members: before }); toast(errText(e, "Couldn't remove — check connection"), "error"); }
  }
  async function toggleMute(v) {
    setMuted(v);
    try {
      await q(`group_member_state?on_conflict=group_id,user_id`, { method:"POST", headers_extra:{ Prefer:"resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ group_id: g.id, user_id: currentUserId, muted: v }) }, token);
      onMuteChange?.();
    } catch (e) { setMuted(!v); toast("Couldn't change notifications — check connection", "error"); }
  }
  async function deleteGroup() {
    const t = tokNow(token);
    try {
      const imgs = await q(`group_posts?group_id=eq.${g.id}&image_url=not.is.null&select=image_url`, {}, token).catch(() => []);
      // Photos first: once the group row is gone, the storage policy can no longer see who may
      // delete them (the creator branch reads `groups.created_by`).
      for (const r of imgs || []) if (r.image_url && !/^https?:/i.test(r.image_url)) await deleteGroupImage(r.image_url, t);
      const rows = await q(`groups?id=eq.${g.id}`, { method:"DELETE" }, token);
      if (Array.isArray(rows) && rows.length === 0) throw new Error("not deleted");
      setStore(p => ({ ...p, groups: (p.groups || []).filter(x => x.id !== g.id) }));
      onClose(); onLeft?.();
    } catch (e) { toast("Couldn't delete the group — check connection", "error"); }
  }
  async function leave() {
    try {
      const res = await rpcR("leave_group", { p_group: g.id }, token);
      if (res === "last_member") {
        confirmAction({ title:`Delete ${g.name}?`, message:"You're the only one left, so leaving deletes the group and its messages.", confirmLabel:"Delete group", destructive:true, onConfirm: deleteGroup });
        return;
      }
      setStore(p => ({ ...p, groups: (p.groups || []).filter(x => x.id !== g.id) }));
      onClose(); onLeft?.();
      toast("You left the group", "success");
    } catch (e) { toast("Couldn't leave — check connection", "error"); }
  }

  return (
    <Sheet open={open} onClose={onClose} z={500} dragHandle
      panelStyle={{ background:C.bg, borderRadius:"18px 18px 0 0", borderTop:`1px solid ${C.overlayEdge}`, maxHeight:"88dvh", padding:"6px 16px calc(env(safe-area-inset-bottom) + 16px)", fontFamily:F }}>
      {open && (adding ? (
        <div data-add-people>
          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
            <button onClick={() => { setAdding(false); setPicked([]); }} aria-label="Back" style={{ background:"none", border:"none", color:C.text, fontSize:20, cursor:"pointer", padding:"4px 8px 4px 0" }}>‹</button>
            <div style={{ flex:1, fontSize:15, fontWeight:700, color:C.text }}>Add people</div>
            <button onClick={addPeople} disabled={!picked.length} data-add-confirm
              style={{ background: picked.length ? C.primary : C.divider, color: picked.length ? C.onPrimary : C.sub, border:"none", borderRadius:16, padding:"7px 14px", fontSize:13, fontWeight:700, cursor: picked.length ? "pointer" : "default", fontFamily:F }}>
              Add{picked.length ? ` (${picked.length})` : ""}
            </button>
          </div>
          <PeoplePicker people={addable} selected={picked} onToggle={id => setPicked(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id])} C={C}/>
        </div>
      ) : (
        <div data-group-info>
          <div style={{ display:"flex", justifyContent:"center", margin:"6px 0 10px" }}><GroupAvatar group={g} store={store} currentUserId={currentUserId} size={64} C={C}/></div>
          <div style={{ display:"flex", gap:8, marginBottom:6 }}>
            <input value={name} onChange={e => setName(e.target.value.slice(0, 60))} onBlur={rename} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
              aria-label="Group name" data-group-name
              style={{ flex:1, minWidth:0, padding:"11px 14px", borderRadius:12, border:`1px solid ${C.border}`, background:C.surface, color:C.text, fontSize:16, fontWeight:700, outline:"none", fontFamily:F, textAlign:"center" }}/>
          </div>
          {g.description?.trim() && <div data-group-about style={{ fontSize:13, color:C.sub, textAlign:"center", lineHeight:1.5, marginBottom:8, whiteSpace:"pre-wrap", overflowWrap:"anywhere" }}>{g.description.trim()}</div>}

          <div style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 2px", borderBottom:`1px solid ${C.divider}` }}>
            <div style={{ flex:1, fontSize:14, color:C.text }}>Mute notifications</div>
            <Switch checked={muted} onChange={toggleMute} label="Mute notifications" C={C}/>
          </div>

          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", margin:"16px 0 6px" }}>
            <div style={{ fontSize:11, fontWeight:700, letterSpacing:1, color:C.sub }}>{members.length} MEMBER{members.length === 1 ? "" : "S"}</div>
            <button onClick={() => setAdding(true)} data-add-people-btn style={{ background:"none", border:"none", color:C.accentInk || C.text, fontSize:13, fontWeight:700, cursor:"pointer", fontFamily:F, padding:"6px 0" }}>+ Add people</button>
          </div>
          {members.map(u => (
            <div key={u.id} style={{ display:"flex", alignItems:"center", gap:11, padding:"8px 0" }}>
              <button onClick={() => { if (u.id !== currentUserId) { onClose(); onOpenProfile?.(u.id); } }} style={{ flex:1, minWidth:0, display:"flex", alignItems:"center", gap:11, background:"none", border:"none", padding:0, cursor:"pointer", textAlign:"left", fontFamily:F }}>
                <Avatar user={u} size={38} C={C}/>
                <div style={{ minWidth:0 }}>
                  <div style={{ fontSize:14, fontWeight:600, color:C.text }}>{u.name || u.username || "Member"}{u.id === currentUserId ? " (you)" : ""}</div>
                  {u.username && <div style={{ fontSize:12, color:C.sub }}>@{u.username}</div>}
                </div>
              </button>
              {u.id === g.createdBy && <span style={{ fontSize:10, fontWeight:700, letterSpacing:0.6, color:C.sub }}>ADMIN</span>}
              {isCreator && u.id !== currentUserId && (
                <button onClick={() => confirmAction({ title:`Remove ${u.name || "them"}?`, message:"They won't see new messages in this group.", confirmLabel:"Remove", destructive:true, onConfirm: () => removeMember(u) })}
                  aria-label={`Remove ${u.name || "member"}`} style={{ background:"none", border:"none", color:C.red, fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:F, padding:"6px 2px" }}>Remove</button>
              )}
            </div>
          ))}
          <button onClick={() => confirmAction({ title:`Leave ${g.name}?`, message:"You'll stop getting messages from this group. Someone in it can add you back.", confirmLabel:"Leave", destructive:true, onConfirm: leave })}
            data-leave-group style={{ width:"100%", marginTop:18, padding:"14px", background:"none", border:`1px solid ${C.border}`, borderRadius:12, color:C.red, fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:F }}>
            Leave group
          </button>
        </div>
      ))}
    </Sheet>
  );
}

// New group: pick people (you follow), name it, create. The server re-checks the follows.
export function NewGroupView({ store, setStore, currentUserId, token, C, onCancel, onCreated }) {
  const [picked, setPicked] = useState([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const people = addablePeople(store, currentUserId);
  const defaultName = picked.slice(0, 3).map(id => ((store.users || []).find(u => u.id === id)?.name || "").split(" ")[0]).filter(Boolean).join(", ");
  async function create() {
    if (!picked.length || busy) return;
    setBusy(true);
    const finalName = (name.trim() || defaultName || "Group").slice(0, 60);
    try {
      const rows = await q("groups", { method:"POST", body: JSON.stringify({ name: finalName, description:"", created_by: currentUserId, member_ids: [currentUserId, ...picked], icon:"🏋️" }) }, token);
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (!row?.id) throw new Error("no row");
      const grp = { id: row.id, name: row.name, description: row.description || "", icon: row.icon || "🏋️", createdBy: row.created_by, members: row.member_ids || [], _localAt: Date.now() };
      setStore(p => ({ ...p, groups: [...(p.groups || []).filter(x => x.id !== grp.id), grp] }));
      rpcR("mark_group_read", { p_group: grp.id }, token).catch(() => {});
      onCreated(grp.id);
    } catch (e) {
      toast(errText(e, "Couldn't create the group — check connection"), "error");
    }
    setBusy(false);
  }
  return (
    <div data-new-group style={{ flex:1, minHeight:0, overflowY:"auto", padding:"12px 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
        <button onClick={onCancel} aria-label="Back" style={{ background:"none", border:"none", color:C.text, fontSize:20, cursor:"pointer", padding:"4px 8px 4px 0" }}>‹</button>
        <div style={{ flex:1, fontSize:15, fontWeight:700, color:C.text }}>New group</div>
        <button onClick={create} disabled={!picked.length || busy} data-create-group
          style={{ background: picked.length ? C.primary : C.divider, color: picked.length ? C.onPrimary : C.sub, border:"none", borderRadius:16, padding:"7px 16px", fontSize:13, fontWeight:700, cursor: picked.length ? "pointer" : "default", fontFamily:F }}>
          {busy ? "…" : "Create"}
        </button>
      </div>
      <input value={name} onChange={e => setName(e.target.value.slice(0, 60))} placeholder={defaultName ? `Group name (${defaultName})` : "Group name"} aria-label="Group name"
        style={{ width:"100%", boxSizing:"border-box", padding:"11px 14px", borderRadius:12, border:`1px solid ${C.border}`, background:C.surface, color:C.text, fontSize:15, outline:"none", fontFamily:F, marginBottom:12 }}/>
      <div style={{ fontSize:11, fontWeight:700, letterSpacing:1, color:C.sub, marginBottom:6 }}>ADD FRIENDS (YOU FOLLOW EACH OTHER)</div>
      <PeoplePicker people={people} selected={picked} onToggle={id => setPicked(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id])} C={C}/>
    </div>
  );
}

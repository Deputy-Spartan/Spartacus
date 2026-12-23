"use client";

import { useEffect, useRef, useState } from "react";
import { SOCIAL_FEED_MAX, SOCIAL_MESSAGE_MAX, SOCIAL_SITES, cleanSocialLink, fillSocialMessage, socialSiteOf, socialSiteWord, type SocialLinkSite } from "@spartacus/shared";
import { api, type NewPostsView, type SocialFeedRow, type SocialPreview, type SocialShareSettings } from "../../../../lib/api";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";

// Streaming › New Posts: tell Discord when you post. The Share button posts a
// card for any link you paste. YouTube channels are watched by themselves;
// TikTok needs a one-time sign-in (TikTok only shares your own videos).

const field = "w-full min-w-0 rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm outline-none focus:border-neon-blue/60";
const label = "mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500";
const small = "rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:border-white/30 hover:text-white disabled:opacity-40";
const gold = "rounded-lg bg-[#f2b33d] px-4 py-2 text-sm font-bold text-[#141922] transition-opacity hover:opacity-90 disabled:opacity-40";
const hint = "text-xs text-slate-500";

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return `${Math.round(h / 24)} days ago`;
};
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

// How the post will look in Discord.
function CardPreview({ text, pings, site, title, thumb, author, link, short }: { text: string; pings: number; site: SocialLinkSite; title?: string | null; thumb?: string | null; author?: string | null; link: string; short?: boolean }) {
  const s = SOCIAL_SITES[site];
  return (
    <div className="rounded-lg bg-[#313338] p-3 text-[14px] text-[#dbdee1]">
      <div className="mb-1 flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#f2b33d] text-xs font-black text-[#141922]">S</span>
        <b className="text-white">Spartacus</b>
        <span className="rounded bg-[#5865f2] px-1 text-[10px] font-bold text-white">APP</span>
      </div>
      <div className="pl-10">
        {pings > 0 && <p className="mb-0.5"><span className="rounded bg-[#5865f2]/30 px-1 text-[#c9cdfb]">@{pings === 1 ? "role" : `${pings} roles`}</span></p>}
        {text && <p className="whitespace-pre-wrap break-words">{text}</p>}
        <div className="mt-1.5 max-w-[432px] rounded border-l-4 bg-[#2b2d31] p-3" style={{ borderColor: hex(s.color) }}>
          {author && <p className="mb-1 text-xs font-semibold text-white">{author}</p>}
          <p className="font-semibold text-[#00a8fc] break-words">{title?.trim() || `New ${socialSiteWord(site, short)}`}</p>
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" className="mt-2 max-h-64 w-full rounded object-cover" />
          ) : (
            <div className="mt-2 grid h-28 place-items-center rounded bg-black/30 text-3xl">{s.emoji}</div>
          )}
          <p className="mt-2 text-[11px] text-[#949ba4]">{s.emoji} {short ? "YouTube Shorts" : s.name} · Today</p>
        </div>
        <span className="mt-1.5 inline-flex items-center gap-1 rounded bg-[#4e5058] px-3 py-1.5 text-sm font-medium text-white" title={link}>
          {s.watch} ↗
        </span>
      </div>
    </div>
  );
}

function Tokens() {
  return (
    <p className={hint}>
      Fill-ins: <code>{"{name}"}</code> who posted, <code>{"{title}"}</code> the post title, <code>{"{site}"}</code> like &quot;TikTok&quot; or &quot;YouTube video&quot;, <code>{"{link}"}</code> the link (the card already has a button, so you rarely need it).
    </p>
  );
}

function SharePanel({ guildId, initial, onPosted }: { guildId: string; initial: SocialShareSettings; onPosted: () => void }) {
  const [link, setLink] = useState("");
  const [s, setS] = useState<SocialShareSettings>(initial);
  const [preview, setPreview] = useState<SocialPreview | null>(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const ask = useRef(0);
  const clean = cleanSocialLink(link);

  useEffect(() => {
    setPreview(null);
    if (!clean) return;
    const n = ++ask.current;
    setLooking(true);
    const t = setTimeout(() => {
      api
        .previewSocialLink(guildId, clean)
        .then((p) => n === ask.current && setPreview(p))
        .catch(() => n === ask.current && setPreview({ site: socialSiteOf(clean), link: clean }))
        .finally(() => n === ask.current && setLooking(false));
    }, 500);
    return () => clearTimeout(t);
  }, [clean, guildId]);

  const site = (preview?.site as SocialLinkSite) ?? (clean ? socialSiteOf(clean) : "other");
  const text = clean ? fillSocialMessage(s.message, { name: preview?.author, title: preview?.title, link: clean, site: socialSiteWord(site, preview?.short) }) : "";

  async function post() {
    if (!clean || !s.channelId) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.shareSocialLink(guildId, { ...s, link: clean });
      setMsg("✅ Posted in Discord.");
      setLink("");
      onPosted();
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : "Couldn't post it."}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <NeonCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-3">
          <div>
            <h2 className="text-lg font-bold">📤 Share a post</h2>
            <p className={hint}>Paste the link to anything you posted: TikTok, YouTube, Kick, Instagram, X, anywhere. Spartacus posts a card with the picture and a button.</p>
          </div>
          <div>
            <span className={label}>Link</span>
            <input className={field} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.tiktok.com/@you/video/…" inputMode="url" />
            {link && !clean && <p className="mt-1 text-xs text-amber-300">That doesn&apos;t look like a link yet.</p>}
          </div>
          <div>
            <span className={label}>Message</span>
            <textarea className={field} rows={2} maxLength={SOCIAL_MESSAGE_MAX} value={s.message} onChange={(e) => setS({ ...s, message: e.target.value })} />
            <Tokens />
          </div>
          <div>
            <span className={label}>Post in</span>
            <ChannelSelect guildId={guildId} value={s.channelId ?? ""} onChange={(channelId) => setS({ ...s, channelId: channelId || null })} />
          </div>
          <div>
            <span className={label}>Ping (optional)</span>
            <RolesPicker guildId={guildId} value={s.pingRoleIds} onChange={(pingRoleIds) => setS({ ...s, pingRoleIds })} empty="No ping." />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={gold} disabled={!clean || !s.channelId || busy} onClick={() => void post()}>
              {busy ? "Posting…" : "📤 Post it"}
            </button>
            {!s.channelId && clean && <span className="text-xs text-amber-300">Pick a channel first.</span>}
            {msg && <span className="text-sm">{msg}</span>}
          </div>
          <p className={hint}>Your message, channel and pings are remembered for next time.</p>
        </div>
        <div className="grid content-start gap-2">
          <span className={label}>How it will look {looking && <span className="normal-case tracking-normal text-slate-400">· reading the link…</span>}</span>
          {clean ? (
            <CardPreview text={text} pings={s.pingRoleIds.length} site={site} title={preview?.title} thumb={preview?.thumb} author={preview?.author} link={clean} short={preview?.short} />
          ) : (
            <div className="grid h-48 place-items-center rounded-lg border border-dashed border-white/10 text-sm text-slate-500">Paste a link to see the card.</div>
          )}
        </div>
      </div>
    </NeonCard>
  );
}

function FeedCard({ guildId, feed, onChange }: { guildId: string; feed: SocialFeedRow; onChange: () => void }) {
  const confirm = useConfirm();
  const [d, setD] = useState(feed);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(feed), [feed]);
  const dirty = d.channelId !== feed.channelId || d.message !== feed.message || d.shorts !== feed.shorts || JSON.stringify(d.pingRoleIds) !== JSON.stringify(feed.pingRoleIds);
  const site = feed.platform as SocialLinkSite;

  async function save(body: Parameters<typeof api.saveSocialFeed>[2]) {
    setBusy(true);
    setNote(null);
    try {
      await api.saveSocialFeed(guildId, feed.id, body);
      setNote("✅ Saved.");
      onChange();
    } catch (e) {
      setNote(`⚠️ ${e instanceof Error ? e.message : "Couldn't save."}`);
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    setNote("Posting…");
    try {
      await api.testSocialFeed(guildId, feed.id);
      setNote("✅ Posted the newest one. Check Discord.");
      onChange();
    } catch (e) {
      setNote(`⚠️ ${e instanceof Error ? e.message : "Couldn't post it."}`);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    const ok = await confirm("Spartacus stops watching this account. Posts already in Discord stay.", { title: `Remove ${feed.name}?`, confirmLabel: "Remove", danger: true });
    if (!ok) return;
    await api.deleteSocialFeed(guildId, feed.id).catch(() => null);
    onChange();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-white/10 bg-base-950/40 p-4">
      <div className="flex flex-wrap items-center gap-3">
        {feed.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={feed.avatar} alt="" className="h-10 w-10 rounded-full object-cover" />
        ) : (
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white/5 text-xl">{SOCIAL_SITES[site].emoji}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{feed.name}</p>
          <p className="text-xs" style={{ color: hex(SOCIAL_SITES[site].color) }}>
            {SOCIAL_SITES[site].emoji} {SOCIAL_SITES[site].name}
            <span className="text-slate-500"> · {feed.checkedAt ? `checked ${ago(feed.checkedAt)}` : "first check within 5 minutes"}</span>
          </p>
        </div>
        <ToggleSwitch enabled={feed.enabled} onChange={(enabled) => void save({ enabled })} label={feed.enabled ? "On" : "Off"} />
      </div>
      {feed.lastError && <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">⚠️ {feed.lastError}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <span className={label}>Post in</span>
          <ChannelSelect guildId={guildId} value={d.channelId} onChange={(channelId) => setD({ ...d, channelId })} />
        </div>
        <div>
          <span className={label}>Ping (optional)</span>
          <RolesPicker guildId={guildId} value={d.pingRoleIds} onChange={(pingRoleIds) => setD({ ...d, pingRoleIds })} empty="No ping." />
        </div>
      </div>
      <div>
        <span className={label}>Message</span>
        <textarea className={field} rows={2} maxLength={SOCIAL_MESSAGE_MAX} value={d.message} onChange={(e) => setD({ ...d, message: e.target.value })} />
        <Tokens />
      </div>
      {site === "youtube" && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-white/5 px-3 py-2">
          <div>
            <p className="text-sm font-semibold">Post Shorts too</p>
            <p className={hint}>Off means only full videos are posted.</p>
          </div>
          <ToggleSwitch enabled={d.shorts} onChange={(shorts) => setD({ ...d, shorts })} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={gold} disabled={!dirty || busy} onClick={() => void save({ channelId: d.channelId, message: d.message, pingRoleIds: d.pingRoleIds, shorts: d.shorts })}>
          Save
        </button>
        <button type="button" className={small} disabled={busy} onClick={() => void test()} title="Posts the newest one now, without the ping, so you can see the card">
          🧪 Post the newest one now
        </button>
        <button type="button" className={`${small} ml-auto text-rose-300`} onClick={() => void remove()}>
          Remove
        </button>
      </div>
      {note && <p className="text-sm">{note}</p>}
    </div>
  );
}

function AddAccounts({ guildId, view, onAdded }: { guildId: string; view: NewPostsView; onAdded: () => void }) {
  const [yt, setYt] = useState("");
  const [ytChannel, setYtChannel] = useState("");
  const [tkChannel, setTkChannel] = useState("");
  const [busy, setBusy] = useState<"yt" | "tk" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const full = view.feeds.length >= SOCIAL_FEED_MAX;

  async function addYt() {
    setBusy("yt");
    setErr(null);
    try {
      await api.addYouTubeFeed(guildId, yt, ytChannel);
      setYt("");
      onAdded();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't add it.");
    } finally {
      setBusy(null);
    }
  }
  async function connectTk() {
    setBusy("tk");
    setErr(null);
    try {
      const r = await api.connectTikTok(guildId, tkChannel);
      window.location.href = r.url;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't start the TikTok sign-in.");
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="grid content-start gap-3 rounded-xl border border-white/10 p-4">
        <h3 className="font-bold">▶️ Add a YouTube channel</h3>
        <p className={hint}>Any channel. Spartacus checks every 5 minutes, no sign-in needed.</p>
        <div>
          <span className={label}>Channel link or @handle</span>
          <input className={field} value={yt} onChange={(e) => setYt(e.target.value)} placeholder="@DeputySpartan or youtube.com/@…" />
        </div>
        <div>
          <span className={label}>Post in</span>
          <ChannelSelect guildId={guildId} value={ytChannel} onChange={setYtChannel} />
        </div>
        <button type="button" className={gold} disabled={!yt.trim() || !ytChannel || busy !== null || full} onClick={() => void addYt()}>
          {busy === "yt" ? "Finding the channel…" : "Add channel"}
        </button>
      </div>
      <div className="grid content-start gap-3 rounded-xl border border-white/10 p-4">
        <h3 className="font-bold">🎵 Connect your TikTok</h3>
        <p className={hint}>Sign in to TikTok once. TikTok only lets Spartacus see your own videos, so connect the account you post from.</p>
        {view.tiktok.ready ? (
          <>
            <div>
              <span className={label}>Post in</span>
              <ChannelSelect guildId={guildId} value={tkChannel} onChange={setTkChannel} />
            </div>
            <button type="button" className={gold} disabled={!tkChannel || busy !== null || full} onClick={() => void connectTk()}>
              {busy === "tk" ? "Opening TikTok…" : "Connect TikTok"}
            </button>
          </>
        ) : (
          <div className="grid gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-100">
            <b>TikTok needs a one-time setup first:</b>
            <span>1. Make an app at developers.tiktok.com and add <b>Login Kit</b> with the scopes <code>user.info.basic</code> and <code>video.list</code>.</span>
            <span>
              2. Set its Redirect URI to <code className="break-all">{view.tiktok.redirect}</code>
            </span>
            <span>3. Put its Client key and Client secret on the bot as <code>TIKTOK_CLIENT_KEY</code> and <code>TIKTOK_CLIENT_SECRET</code>.</span>
            <span>Until TikTok approves the app, add your own TikTok as a test user in the app&apos;s Sandbox so it works for you.</span>
          </div>
        )}
      </div>
      {full && <p className="text-xs text-amber-300 md:col-span-2">That&apos;s {SOCIAL_FEED_MAX} accounts, the most you can watch. Remove one to add another.</p>}
      {err && <p className="text-sm text-amber-300 md:col-span-2">⚠️ {err}</p>}
    </div>
  );
}

export default function NewPostsPage({ params }: { params: { guildId: string } }) {
  const { guildId } = params;
  const [view, setView] = useState<NewPostsView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const refresh = () =>
    api
      .getNewPosts(guildId)
      .then((v) => {
        setView(v);
        setLoadError(null);
      })
      .catch((e: Error) => setLoadError(e.message || "Couldn't load New Posts."));
  useEffect(() => {
    void refresh();
    const q = new URLSearchParams(window.location.search);
    if (q.get("connected") === "tiktok") setFlash("✅ TikTok connected. Your new videos will be posted within 5 minutes of going up.");
    else if (q.get("connectError")) setFlash(`⚠️ ${q.get("connectError")}`);
    if (q.has("connected") || q.has("connectError")) window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  return (
    <div className="max-w-6xl grid gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">📣 New Posts</h1>
          <p className="mt-1 text-sm text-slate-400">Tell your server when you post. Share any link by hand, or let Spartacus post your new YouTube videos and TikToks by itself.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>

      {flash && <p className={`rounded-lg border px-3 py-2 text-sm ${flash.startsWith("✅") ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-amber-400/30 bg-amber-400/10 text-amber-200"}`}>{flash}</p>}
      {loadError && <p className="text-sm text-amber-300">⚠️ {loadError}</p>}
      {!view && !loadError && <p className={hint}>Loading…</p>}

      {view && (
        <>
          <SharePanel guildId={guildId} initial={view.share} onPosted={() => void refresh()} />

          <NeonCard>
            <div className="grid gap-4">
              <div>
                <h2 className="text-lg font-bold">🔔 Post my new uploads by themselves</h2>
                <p className={hint}>Spartacus checks every 5 minutes and posts each new one. Videos you already had are never posted, only new ones.</p>
              </div>
              <AddAccounts guildId={guildId} view={view} onAdded={() => void refresh()} />
              {view.feeds.length > 0 && (
                <div className="grid gap-3">
                  {view.feeds.map((f) => (
                    <FeedCard key={f.id} guildId={guildId} feed={f} onChange={() => void refresh()} />
                  ))}
                </div>
              )}
            </div>
          </NeonCard>

          <NeonCard>
            <h2 className="text-lg font-bold">🕘 Recent posts</h2>
            {!view.posts.length && <p className={`${hint} mt-2`}>Nothing posted yet.</p>}
            <div className="mt-2 grid gap-2">
              {view.posts.map((p) => {
                const s = SOCIAL_SITES[(p.site as SocialLinkSite) in SOCIAL_SITES ? (p.site as SocialLinkSite) : "other"];
                return (
                  <a key={p.id} href={p.link} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg border border-white/5 px-3 py-2 text-sm hover:border-white/20">
                    <span>{s.emoji}</span>
                    <span className="min-w-0 flex-1 truncate">{p.title || p.link}</span>
                    <span className="shrink-0 text-xs text-slate-500">{p.feedId ? "automatic" : "shared"} · {ago(p.createdAt)}</span>
                  </a>
                );
              })}
            </div>
          </NeonCard>
        </>
      )}
    </div>
  );
}

"use client";

// Quick posting from the phone. Each form uses the same API calls as the
// dashboard page it comes from; the full pages have every extra option.
import { useEffect, useState } from "react";
import { api, type DiscordChannelOption, type DiscordRoleOption, type EmbedCreatorPresetRow } from "../../lib/api";
import { useApp, type PostKind } from "./context";
import { Tile, Row, SLOGO } from "./ui";

const KINDS: Array<[PostKind, string, string, string, number, string]> = [
  ["ann", "📢", "Announcement", "News with an optional ping", 217, "/announcements"],
  ["event", "⚔️", "Event", "With RSVP buttons and a reminder", 356, "/events"],
  ["give", "🎁", "Giveaway", "An entry button picks the winners", 150, "/giveaways"],
  ["poll", "🗳️", "Poll", "Up to 5 choices", 268, "/polls"],
  ["sticky", "📌", "Sticky message", "Stays at the bottom of a channel", 36, "/sticky-messages"],
  ["saved", "🧱", "Saved post", "Post one of your saved designs", 188, "/embed-creator"],
];
const NUM = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

export function PostTab() {
  const app = useApp();
  return (
    <>
      <p style={{ color: "var(--dim)", fontSize: 14, margin: "0 0 10px" }}>What do you want to post?</p>
      <div className="ma-card">
        {KINDS.map(([k, e, name, sub, h]) => (
          <Row key={k} icon={<Tile e={e} h={h} />} title={name} sub={sub} onClick={() => app.open({ kind: "compose", type: k })} />
        ))}
      </div>
    </>
  );
}

// "2026-12-04T20:00" (phone's time) for a datetime-local box, some hours from now.
function localIn(hours: number) {
  const d = new Date(Date.now() + hours * 3600_000);
  d.setMinutes(0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function Composer({ type }: { type: PostKind }) {
  const app = useApp();
  const [, e, name, sub, h, page] = KINDS.find((k) => k[0] === type)!;
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  const [presets, setPresets] = useState<EmbedCreatorPresetRow[]>([]);
  const [channelId, setChannelId] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [ping, setPing] = useState("");
  const [when, setWhen] = useState(localIn(24));
  const [hours, setHours] = useState(24);
  const [winners, setWinners] = useState(1);
  const [choices, setChoices] = useState(["", "", ""]);
  const [every, setEvery] = useState(5);
  const [presetId, setPresetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .getDiscordChannels(app.guildId)
      .then((c) => setChannels(c.textChannels))
      .catch(() => setErr("Couldn't load your channels."));
    if (type === "ann") api.getDiscordRoles(app.guildId).then(setRoles).catch(() => null);
    if (type === "saved") api.getEmbedCreatorPresets(app.guildId).then(setPresets).catch(() => null);
  }, [app.guildId, type]);

  const preset = presets.find((p) => p.id === presetId);
  const filled = choices.map((c) => c.trim()).filter(Boolean);

  async function post() {
    setErr(null);
    if (!channelId) return setErr("Pick a channel.");
    if (type === "saved" && !preset) return setErr("Pick a saved post.");
    if (type !== "saved" && type !== "sticky" && !title.trim()) return setErr(type === "poll" ? "Write the question." : type === "give" ? "Write the prize." : "Write a title.");
    if (type === "sticky" && !text.trim()) return setErr("Write the message.");
    if (type === "poll" && filled.length < 2) return setErr("A poll needs at least 2 choices.");
    if (type === "event" && new Date(when).getTime() < Date.now()) return setErr("Pick a time that hasn't passed.");
    setBusy(true);
    try {
      if (type === "ann") {
        await api.sendMessage(app.guildId, {
          channelId,
          content: ping ? (ping === "everyone" ? "@everyone" : `<@&${ping}>`) : "",
          embedEnabled: true,
          embedTitle: title.trim(),
          embedDescription: text,
          embedColor: "#7B99BC",
          buttons: [],
        });
      } else if (type === "event") {
        await api.createEvent(app.guildId, {
          title: title.trim(),
          description: text,
          channelId,
          startTime: new Date(when).toISOString(),
          reminderMinutesBefore: 30,
          embedEnabled: true,
          embedColor: "#D63C3C",
          buttons: [],
          enabledRoles: ["ATTENDING", "ABSENT"],
          rsvpOptions: [
            { key: "going", emoji: "✅", label: "Going", color: "green", going: true },
            { key: "maybe", emoji: "🤔", label: "Maybe", color: "grey", going: false },
            { key: "out", emoji: "❌", label: "Can't make it", color: "grey", going: false },
          ],
        });
      } else if (type === "give") {
        await api.addGiveaway(app.guildId, {
          channelId,
          prize: title.trim(),
          description: text || undefined,
          winnerCount: Math.max(1, winners),
          endsAt: new Date(Date.now() + Math.max(1, hours) * 3600_000).toISOString(),
        });
      } else if (type === "poll") {
        await api.addPoll(app.guildId, {
          channelId,
          question: title.trim(),
          options: filled,
          emojis: NUM.slice(0, filled.length),
          durationMode: "TIMER",
          hours: Math.max(1, hours),
          minutes: 0,
        });
      } else if (type === "sticky") {
        await api.addStickyMessage(app.guildId, channelId, {
          content: text,
          repostAfter: Math.max(1, every),
          embedEnabled: false,
          embedTitle: null,
          embedDescription: null,
          embedColor: null,
          buttons: [],
        });
      } else if (preset) {
        await api.sendEmbedCreatorMessage(app.guildId, {
          mode: "bot",
          channelId,
          content: preset.data.content,
          embeds: preset.data.embeds,
          components: preset.data.components,
          presetId: preset.id,
        });
      }
      const ch = channels.find((c) => c.id === channelId)?.name ?? "the channel";
      app.say(type === "sticky" ? `Sticky set in #${ch}` : `Posted in #${ch}`);
      app.go("home");
    } catch (x) {
      const m = x instanceof Error ? x.message : "";
      setErr(type === "sticky" && /exist|unique|already/i.test(m) ? "That channel already has a sticky. Change it on the Sticky Messages page." : m || "Couldn't post it.");
    } finally {
      setBusy(false);
    }
  }

  const color = type === "event" ? "#D63C3C" : type === "give" ? "#3fb37f" : "#7B99BC";
  const previewTitle = type === "saved" ? preset?.data.embeds[0]?.title ?? preset?.name ?? "" : type === "sticky" ? "" : title;
  const previewText = type === "saved" ? preset?.data.embeds[0]?.description ?? preset?.data.content ?? "" : text;

  return (
    <>
      <div className="ma-hero">
        <Tile e={e} h={h} size="xl" />
        <div>
          <h2>New {name.toLowerCase()}</h2>
          <p>{sub}</p>
        </div>
      </div>

      <div className="ma-card">
        <label className="ma-field">
          <span>Channel</span>
          <select className="ma-in" value={channelId} onChange={(ev) => setChannelId(ev.target.value)}>
            <option value="">Pick one</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
        </label>
        {type === "ann" && (
          <label className="ma-field">
            <span>Ping</span>
            <select className="ma-in" value={ping} onChange={(ev) => setPing(ev.target.value)}>
              <option value="">Nobody</option>
              <option value="everyone">@everyone</option>
              {roles
                .filter((r) => r.name !== "@everyone")
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {type === "event" && (
          <label className="ma-field">
            <span>Starts</span>
            <input className="ma-in" type="datetime-local" value={when} onChange={(ev) => setWhen(ev.target.value)} />
          </label>
        )}
        {(type === "give" || type === "poll") && (
          <label className="ma-field">
            <span>Ends after (hours)</span>
            <input className="ma-in" style={{ maxWidth: 90 }} type="number" min={1} max={720} value={hours} onChange={(ev) => setHours(Number(ev.target.value))} />
          </label>
        )}
        {type === "give" && (
          <label className="ma-field">
            <span>Winners</span>
            <input className="ma-in" style={{ maxWidth: 90 }} type="number" min={1} max={20} value={winners} onChange={(ev) => setWinners(Number(ev.target.value))} />
          </label>
        )}
        {type === "sticky" && (
          <label className="ma-field">
            <span>Repost after (messages)</span>
            <input className="ma-in" style={{ maxWidth: 90 }} type="number" min={1} max={100} value={every} onChange={(ev) => setEvery(Number(ev.target.value))} />
          </label>
        )}
        {type === "saved" && (
          <label className="ma-field">
            <span>Design</span>
            <select className="ma-in" value={presetId} onChange={(ev) => setPresetId(ev.target.value)}>
              <option value="">Pick one</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {type !== "saved" && (
        <div className="ma-card pad">
          {type !== "sticky" && (
            <input
              className="ma-in wide"
              style={{ marginBottom: 8 }}
              placeholder={type === "poll" ? "Question" : type === "give" ? "Prize" : "Title"}
              value={title}
              maxLength={type === "poll" ? 300 : 256}
              onChange={(ev) => setTitle(ev.target.value)}
            />
          )}
          {type === "poll" ? (
            <>
              {choices.map((c, i) => (
                <input
                  key={i}
                  className="ma-in wide"
                  style={{ marginBottom: 8 }}
                  placeholder={`${NUM[i]} Choice ${i + 1}${i > 1 ? " (optional)" : ""}`}
                  value={c}
                  maxLength={55}
                  onChange={(ev) => setChoices((all) => all.map((x, j) => (j === i ? ev.target.value : x)))}
                />
              ))}
              {choices.length < 5 && (
                <button type="button" className="ma-btn ghost" onClick={() => setChoices((all) => [...all, ""])}>
                  ＋ Add a choice
                </button>
              )}
            </>
          ) : (
            <textarea className="ma-in wide" placeholder={type === "sticky" ? "The sticky message" : "Message (optional)"} value={text} maxLength={4000} onChange={(ev) => setText(ev.target.value)} />
          )}
        </div>
      )}

      <div className="ma-h">Preview</div>
      <div className="ma-preview">
        <span className="ma-pav">{SLOGO}</span>
        <div style={{ flex: 1 }}>
          <div className="ma-who">
            Spartacus <em>✓ APP</em>
            <small>Today</small>
          </div>
          {type === "sticky" ? (
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text || "Your sticky message"}</div>
          ) : (
            <div className="ma-emb" style={{ borderLeftColor: color }}>
              <b>{previewTitle || (type === "poll" ? "Your question" : type === "give" ? "Your prize" : "Your title")}</b>
              {type === "poll" ? filled.map((c, i) => <div key={i}>{`${NUM[i]} ${c}`}</div>) : previewText}
              {type === "event" && (
                <div>
                  {[
                    ["✅ Going", "#248046"],
                    ["🤔 Maybe", "#4e5058"],
                    ["❌ Can't make it", "#4e5058"],
                  ].map(([l, c]) => (
                    <span key={l} className="ma-dbtn" style={{ background: c }}>
                      {l}
                    </span>
                  ))}
                </div>
              )}
              {type === "give" && (
                <div>
                  <span className="ma-dbtn" style={{ background: "#5865f2" }}>
                    🎉 Enter
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {err && <p className="ma-err">{err}</p>}
      <div className="ma-btns">
        <button type="button" className="ma-btn" disabled={busy} onClick={post}>
          {busy ? "Posting…" : type === "sticky" ? "Make sticky" : type === "event" ? "Create event" : "Post now"}
        </button>
      </div>
      <button type="button" className="ma-btn ghost" style={{ marginTop: 8 }} onClick={() => app.openPage(page)}>
        More options on the full page
      </button>
    </>
  );
}

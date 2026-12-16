"use client";

import { useEffect, useState } from "react";
import { api, type InactiveView, type ServerGuardSettings, type ServerGuardView, type StaffBoardRow } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function ago(iso: string | null) {
  if (!iso) return "never";
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
}
const btn = "rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-40";

export default function ServerGuardPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const confirm = useConfirm();
  const [v, setV] = useState<ServerGuardView | null>(null);
  const [s, setS] = useState<ServerGuardSettings | null>(null);
  const [words, setWords] = useState("");
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const [range, setRange] = useState<7 | 30>(7);
  const [board, setBoard] = useState<StaffBoardRow[] | null>(null);

  const [days, setDays] = useState(60);
  const [inactive, setInactive] = useState<InactiveView | null>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [dmFirst, setDmFirst] = useState(true);

  useEffect(() => {
    api.getServerGuard(guildId).then((x) => {
      setV(x);
      setS(x.settings);
      setWords(x.settings.nameBlockedWords.join("\n"));
    });
  }, [guildId]);

  useEffect(() => {
    setBoard(null);
    api.getStaffBoard(guildId, range).then(setBoard).catch(() => setBoard([]));
  }, [guildId, range]);

  async function save() {
    if (!s) return;
    const x = await api.saveServerGuard(guildId, s);
    setV(x);
  }
  const autoSave = useAutoSave(s, save);
  const say = (key: string, ok: boolean, text: string) => setMsg((m) => ({ ...m, [key]: { ok, text } }));
  const Note = ({ k }: { k: string }) => (msg[k] ? <p className={`text-sm pb-3 ${msg[k].ok ? "text-emerald-400" : "text-rose-400"}`}>{msg[k].text}</p> : null);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      say(key, false, (e as Error).message || "Couldn't reach the bot. Try again in a minute.");
    } finally {
      setBusy(null);
    }
  }

  if (!v || !s) return <p className="text-slate-400">Loading…</p>;
  const set = (patch: Partial<ServerGuardSettings>) => setS({ ...s, ...patch });
  const noChannel = !s.staffChannelId;
  const picked = inactive ? inactive.members.filter((m) => !keep.has(m.id)) : [];

  return (
    <div>
      <ModuleHeader guildId={guildId} moduleKey="MODERATION" title="Server Guard" description="Catch ban dodgers and scam links, keep names clean, share bans between your servers, time-limited bans, see what your staff are doing, and clear out inactive members." />

      <SettingsSection title="📣 Staff alert channel" description="Where alt alerts, removed scam links, names that need a look, shared bans and ended temp bans are posted. Use a staff-only channel.">
        <SettingRow label="Alert channel" required>
          <ChannelSelect guildId={guildId} value={s.staffChannelId} onChange={(id) => set({ staffChannelId: id || null })} placeholder="Pick a staff channel" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🚩 Alt and ban-dodge alerts" description="When someone joins with the same profile picture as a banned member, a name that looks like a banned name, or right after a ban on a new account, staff get an alert with Ban, Timeout + watch and Not an alt buttons. A new account alone doesn't trigger it.">
        <SettingRow label="Alt alerts" help={noChannel ? "Pick the alert channel above first." : "Checks every new member against your ban list."}>
          <ToggleSwitch enabled={s.altAlerts} onChange={(on) => set({ altAlerts: on })} label="Alt alerts" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🛡️ Scam link blocker" description="Deletes known phishing and fake 'free Nitro' or Steam links the moment they're posted, using a list of scam sites that updates itself. Normal links still work. Staff with Manage Messages are never blocked.">
        <SettingRow label="Block scam links">
          <ToggleSwitch enabled={s.scamBlock} onChange={(on) => set({ scamBlock: on })} label="Block scam links" />
        </SettingRow>
        <SettingRow label="Time out the poster (minutes)" help="Stops a hacked account spamming every channel. 0 = only delete the link.">
          <NumberInput label="Timeout minutes" value={s.scamTimeoutMinutes} onChange={(n) => set({ scamTimeoutMinutes: n })} min={0} max={40320} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🏷️ Name cleanup" description="Fixes server names when people join or change them. Names it can't fix (blank, or the member ranks above Spartacus) go to the alert channel. Needs Manage Nicknames.">
        <SettingRow label="Clean up names">
          <ToggleSwitch enabled={s.nameCleanup} onChange={(on) => set({ nameCleanup: on })} label="Clean up names" />
        </SettingRow>
        <SettingRow label="Remove list-jumping symbols" help='"!!!Kilo" becomes "Kilo". Emoji are kept.'>
          <ToggleSwitch enabled={s.nameFixSymbols} onChange={(on) => set({ nameFixSymbols: on })} label="Remove list-jumping symbols" />
        </SettingRow>
        <SettingRow label="Make fancy letters readable" help='"ʀᴏᴏᴋɪᴇ" or "𝕂𝕚𝕝𝕠" become normal letters, so people can @mention them.'>
          <ToggleSwitch enabled={s.nameFixFancy} onChange={(on) => set({ nameFixFancy: on })} label="Make fancy letters readable" />
        </SettingRow>
        <SettingRow label="Blocked words" help="One per line. A name with one of these becomes 'Member 1234'. At least 3 letters each." wide>
          <textarea
            className="w-full min-h-[96px] bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
            value={words}
            onChange={(e) => setWords(e.target.value)}
            onBlur={() => set({ nameBlockedWords: words.split("\n").map((w) => w.trim()).filter((w) => w.length >= 3) })}
            aria-label="Blocked words in names"
            placeholder="one word per line"
          />
        </SettingRow>
        <div className="py-3">
          <button
            type="button"
            disabled={!!busy}
            className={`${btn} border-neon-blue/40 bg-neon-blue/20 text-neon-blue`}
            onClick={() =>
              run("names", async () => {
                await save();
                const r = await api.runNameCleanup(guildId);
                say("names", true, `Checked ${r.checked} members: fixed ${r.fixed}${r.staff ? `, ${r.staff} sent to the alert channel for a look` : ""}.`);
              })
            }
          >
            {busy === "names" ? "Checking everyone…" : "Run cleanup on everyone now"}
          </button>
        </div>
        <Note k="names" />
      </SettingsSection>

      <SettingsSection title="🔗 Shared bans" description="Bans here also happen in the servers you switch on below. Only servers you manage, with Spartacus in them, are listed. Set it up in each server for bans to go both ways.">
        {v.linkable.length === 0 ? (
          <p className="py-3 text-sm text-slate-400">No other servers to link. Add Spartacus to another server you manage and it shows up here.</p>
        ) : (
          v.linkable.map((g) => (
            <SettingRow key={g.id} label={g.name} help={g.members ? `${g.members} members` : undefined}>
              <ToggleSwitch
                enabled={s.sharedBanGuildIds.includes(g.id)}
                onChange={(on) => set({ sharedBanGuildIds: on ? [...s.sharedBanGuildIds, g.id] : s.sharedBanGuildIds.filter((x) => x !== g.id) })}
                label={`Share bans with ${g.name}`}
              />
            </SettingRow>
          ))
        )}
        <SettingRow label="Share unbans too" help="Unbanning someone here also unbans them in those servers.">
          <ToggleSwitch enabled={s.shareUnbans} onChange={(on) => set({ shareUnbans: on })} label="Share unbans too" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="⏰ Temp bans" description="Use /ban with time, like /ban user:@name time:7d. Spartacus lifts it when the time is up, and can DM them an invite back (invite_back).">
        {v.tempBans.length === 0 ? (
          <p className="py-3 text-sm text-slate-400">No temp bans running.</p>
        ) : (
          <ul className="grid gap-2 py-3">
            {v.tempBans.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-base-950 px-3 py-2.5">
                <div className="flex-1 min-w-[200px]">
                  <p className="text-sm font-semibold">{t.name}</p>
                  <p className="text-xs text-slate-400">
                    Ends {when(t.until)} · by {t.by}
                    {t.reason ? ` · ${t.reason}` : ""}
                    {t.dmInvite ? " · invite back" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!!busy}
                  className={`${btn} border-white/15 bg-white/5`}
                  onClick={async () => {
                    if (await confirm(`Unban ${t.name} now?`, { title: "Lift ban early", confirmLabel: "Unban" })) await run("temp", async () => setV(await api.liftTempBan(guildId, t.id)));
                  }}
                >
                  Lift now
                </button>
              </li>
            ))}
          </ul>
        )}
        <Note k="temp" />
      </SettingsSection>

      <SettingsSection title="📊 Staff activity" description="What each staff member did: tickets and reports they claimed, warnings and other cases, applications they reviewed. Anyone with nothing in 7 days is marked quiet.">
        <div className="flex flex-wrap gap-2 py-3">
          {([7, 30] as const).map((d) => (
            <button key={d} type="button" onClick={() => setRange(d)} className={`${btn} ${range === d ? "border-neon-blue/50 bg-neon-blue/20 text-neon-blue" : "border-white/15 bg-white/5"}`}>
              {d === 7 ? "This week" : "This month"}
            </button>
          ))}
        </div>
        {!board ? (
          <p className="pb-3 text-sm text-slate-400">Loading…</p>
        ) : board.length === 0 ? (
          <p className="pb-3 text-sm text-slate-400">No staff found. Staff are members with Manage Messages, Timeout, Kick, Ban, Manage Server or Admin.</p>
        ) : (
          <div className="overflow-x-auto pb-3">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="py-2 pr-3 font-semibold">Staff</th>
                  <th className="py-2 pr-3 font-semibold">Tickets</th>
                  <th className="py-2 pr-3 font-semibold">Warns</th>
                  <th className="py-2 pr-3 font-semibold">All cases</th>
                  <th className="py-2 pr-3 font-semibold">Reports</th>
                  <th className="py-2 pr-3 font-semibold">Apps</th>
                  <th className="py-2 pr-3 font-semibold">Last staff action</th>
                </tr>
              </thead>
              <tbody>
                {board.map((r) => (
                  <tr key={r.userId} className="border-t border-white/5">
                    <td className="py-2.5 pr-3 font-semibold">{r.name}</td>
                    <td className="py-2.5 pr-3">{r.tickets}</td>
                    <td className="py-2.5 pr-3">{r.warns}</td>
                    <td className="py-2.5 pr-3">{r.cases}</td>
                    <td className="py-2.5 pr-3">{r.reports}</td>
                    <td className="py-2.5 pr-3">{r.apps}</td>
                    <td className={`py-2.5 pr-3 ${r.quiet ? "text-amber-300" : "text-slate-300"}`}>
                      {r.quiet ? `Quiet · ${ago(r.lastAction)}` : ago(r.lastAction)}
                      {r.lastSeen ? <span className="block text-xs text-slate-500">chatted {ago(r.lastSeen)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <SettingRow label="Weekly post" help="Posts this week's board every Monday. Use a staff-only channel. Empty = off.">
          <ChannelSelect guildId={guildId} value={s.staffBoardChannelId} onChange={(id) => set({ staffBoardChannelId: id || null })} placeholder="Off" />
        </SettingRow>
        <div className="py-3">
          <button
            type="button"
            disabled={!!busy || !s.staffBoardChannelId}
            className={`${btn} border-white/15 bg-white/5`}
            onClick={() =>
              run("board", async () => {
                await save();
                await api.postStaffBoard(guildId);
                say("board", true, "Posted this week's board.");
              })
            }
          >
            Post it now
          </button>
        </div>
        <Note k="board" />
      </SettingsSection>

      <SettingsSection title="🧹 Inactive member cleanup" description="Members who haven't chatted or joined voice in a while. Staff, boosters, bots and roles you exempt are always skipped. Spartacus started watching activity when this update went live, so it gets more accurate over time.">
        <SettingRow label="Never remove these roles" wide>
          <RolesPicker guildId={guildId} value={s.inactiveExemptRoleIds} onChange={(ids) => set({ inactiveExemptRoleIds: ids })} add="Add a role to keep…" />
        </SettingRow>
        <div className="flex flex-wrap items-center gap-2 py-3">
          <span className="text-sm text-slate-300 mr-1">Quiet for</span>
          {[30, 60, 90, 180].map((d) => (
            <button key={d} type="button" onClick={() => { setDays(d); setInactive(null); }} className={`${btn} ${days === d ? "border-neon-blue/50 bg-neon-blue/20 text-neon-blue" : "border-white/15 bg-white/5"}`}>
              {d} days
            </button>
          ))}
          <button
            type="button"
            disabled={!!busy}
            className={`${btn} border-neon-blue/40 bg-neon-blue/20 text-neon-blue`}
            onClick={() =>
              run("inactive", async () => {
                await save();
                setKeep(new Set());
                setInactive(await api.getInactive(guildId, days));
              })
            }
          >
            {busy === "inactive" ? "Looking…" : "Find inactive members"}
          </button>
        </div>
        {inactive && (
          <div className="grid gap-3 pb-3">
            <p className="text-sm text-slate-400">
              {inactive.members.length} of {inactive.total} members quiet for {days}+ days. Skipped {inactive.skipped} staff, boosters and kept roles.
              {inactive.unknown ? ` ${inactive.unknown} more have no activity on record yet; they'll show once Spartacus has watched for ${days} days${inactive.trackingSince ? ` (since ${when(inactive.trackingSince)})` : ""}.` : ""}
            </p>
            {inactive.members.length > 0 && (
              <>
                <ul className="grid gap-1.5 max-h-[420px] overflow-y-auto pr-1">
                  {inactive.members.map((m) => (
                    <li key={m.id} className="flex items-center gap-3 rounded-lg bg-base-950 px-3 py-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.avatar} alt="" className="h-8 w-8 rounded-full" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{m.name}</p>
                        <p className="text-xs text-slate-400">Last seen {ago(m.lastSeen)}</p>
                      </div>
                      <ToggleSwitch
                        enabled={!keep.has(m.id)}
                        onChange={(on) => {
                          const next = new Set(keep);
                          if (on) next.delete(m.id);
                          else next.add(m.id);
                          setKeep(next);
                        }}
                        label={`Include ${m.name}`}
                        size="sm"
                      />
                    </li>
                  ))}
                </ul>
                <SettingRow label="DM them first" help="They get 3 days to say anything or join voice. Anyone still quiet is removed after.">
                  <ToggleSwitch enabled={dmFirst} onChange={setDmFirst} label="DM them first" />
                </SettingRow>
                <button
                  type="button"
                  disabled={!!busy || picked.length === 0}
                  className={`${btn} justify-self-start border-rose-500/40 bg-rose-500/20 text-rose-300`}
                  onClick={async () => {
                    const text = dmFirst ? `DM ${picked.length} members now, and remove anyone still quiet in 3 days?` : `Remove ${picked.length} members now? They can rejoin with an invite.`;
                    if (!(await confirm(text, { title: "Inactive cleanup", confirmLabel: dmFirst ? "DM them" : "Remove", danger: true }))) return;
                    await run("inactive", async () => {
                      const r = await api.startInactiveCleanup(guildId, { userIds: picked.map((m) => m.id), days, dmFirst });
                      say("inactive", true, r.message);
                      setInactive(null);
                    });
                  }}
                >
                  {dmFirst ? `DM ${picked.length} members, remove in 3 days` : `Remove ${picked.length} members now`}
                </button>
              </>
            )}
          </div>
        )}
        <Note k="inactive" />
      </SettingsSection>

      <SaveStatus status={autoSave} onSave={save} />
    </div>
  );
}

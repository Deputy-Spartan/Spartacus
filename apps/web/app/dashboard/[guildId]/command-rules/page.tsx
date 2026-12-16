"use client";

import { useEffect, useState } from "react";
import { TEMP_POWERS } from "@spartacus/shared";
import { api } from "../../../../lib/api";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { btnBlue, btnGhost, card, ChannelsPicker, CommandList, input, Msg, RemoveButton, ToolHeader } from "../../../../components/tools/ToolBits";

type Catalog = { commands: { name: string; section: string; staff: boolean }[]; sections: string[] };

function CommandsPicker({ catalog, value, onChange, empty }: { catalog: Catalog | null; value: string[]; onChange: (v: string[]) => void; empty: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {value.length === 0 && <span className="text-xs text-slate-500">{empty}</span>}
        {value.map((c) => (
          <button key={c} type="button" className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-200 hover:border-rose-400/50" onClick={() => onChange(value.filter((x) => x !== c))} aria-label={`Remove /${c}`}>
            /{c} ✕
          </button>
        ))}
      </div>
      <select className={input} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} aria-label="Add a command">
        <option value="">+ Add a command…</option>
        {(catalog?.commands ?? [])
          .filter((c) => !value.includes(c.name))
          .map((c) => (
            <option key={c.name} value={c.name}>
              /{c.name} · {c.section}
            </option>
          ))}
      </select>
    </div>
  );
}

function Usage({ guildId }: { guildId: string }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getCommandUsage>> | null>(null);
  useEffect(() => {
    setData(null);
    api.getCommandUsage(guildId, days).then(setData).catch(() => setData({ total: 0, never: [], used: [] }));
  }, [guildId, days]);
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="flex gap-2">
        {[7, 30, 90].map((d) => (
          <button key={d} type="button" className={d === days ? btnBlue : btnGhost} onClick={() => setDays(d)}>
            Last {d} days
          </button>
        ))}
      </div>
      {!data ? (
        <p className="text-sm text-slate-400">Loading…</p>
      ) : (
        <>
          <p className="text-sm text-slate-300">
            <b>{data.total.toLocaleString()}</b> command uses. Counting started when this was added.
          </p>
          <ul className="flex flex-col gap-1">
            {data.used.slice(0, 30).map((u) => (
              <li key={u.command} className="flex flex-wrap items-center gap-2 text-sm">
                <code className="w-40 text-neon-blue">/{u.command}</code>
                <span className="text-slate-200">{u.uses.toLocaleString()} uses</span>
                <span className="text-slate-500">
                  · {u.people} {u.people === 1 ? "person" : "people"} · most: {u.top.map((t) => `${t.name} (${t.n})`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
          {data.never.length > 0 && (
            <p className="text-xs text-slate-500">
              Never used: {data.never.slice(0, 80).map((n) => `/${n}`).join(", ")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default function CommandRulesPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const pause = useTool(guildId, "cmdPause");
  const where = useTool(guildId, "cmdChannels");
  const cd = useTool(guildId, "cmdCooldowns");
  const alias = useTool(guildId, "cmdAliases");
  const duty = useTool(guildId, "dutyMode");
  const powers = useTool(guildId, "tempPowers");
  const appr = useTool(guildId, "cmdApprovals");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [aliasMsg, setAliasMsg] = useState<{ ok: boolean; text: string }>();
  const [draftAliases, setDraftAliases] = useState<{ alias: string; command: string }[] | null>(null);

  useEffect(() => {
    api.getCommandCatalog(guildId).then(setCatalog).catch(() => null);
  }, [guildId]);

  const all = [pause, where, cd, alias, duty, powers, appr];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!pause.value || !where.value || !cd.value || !alias.value || !duty.value || !powers.value || !appr.value) return <p className="text-slate-400">Loading…</p>;
  const aliases = draftAliases ?? alias.value.aliases;
  const setAliases = (next: typeof aliases) => {
    setDraftAliases(next);
    alias.set({ aliases: next });
  };

  return (
    <div>
      <ToolHeader icon="🎛️" title="Command Rules" description="Pause fun commands, keep commands in bot channels, cooldowns per role, short names, on-duty mode, temporary powers, two-person approval for risky commands, and usage stats." />

      <SettingsSection title="⏸️ Pause commands" description="One switch to stop fun commands during an event or a lockdown. Staff (Manage Server) and moderation commands still work.">
        <SettingRow label="Pause now">
          <ToggleSwitch enabled={pause.value.paused} onChange={(on) => pause.set({ paused: on })} label="Pause now" />
        </SettingRow>
        <SettingRow label="Sections to pause" wide>
          <div className="flex flex-wrap gap-3">
            {(catalog?.sections ?? pause.value.sections).map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm text-slate-300">
                <ToggleSwitch size="sm" enabled={pause.value!.sections.includes(s)} onChange={(on) => pause.set({ sections: on ? [...pause.value!.sections, s] : pause.value!.sections.filter((x) => x !== s) })} label={s} />
                {s}
              </label>
            ))}
          </div>
        </SettingRow>
        <SettingRow label="Also pause these" wide>
          <CommandsPicker catalog={catalog} value={pause.value.commands} onChange={(c) => pause.set({ commands: c })} empty="No extra commands." />
        </SettingRow>
        <SettingRow label="Message" wide>
          <input className={`${input} w-full`} maxLength={300} placeholder="⏸️ Fun commands are paused right now. Try again later!" value={pause.value.message} onChange={(e) => pause.set({ message: e.target.value })} aria-label="Pause message" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="📍 Command channels" description="Member commands only work in the channels you pick. Anyone using one elsewhere gets a friendly pointer.">
        <SettingRow label="Command channels">
          <ToggleSwitch enabled={where.value.enabled} onChange={(on) => where.set({ enabled: on })} label="Command channels" />
        </SettingRow>
        <SettingRow label="Allowed channels" required wide>
          <ChannelsPicker guildId={guildId} value={where.value.channelIds} onChange={(ids) => where.set({ channelIds: ids })} empty="Pick at least one, like #bot-commands." />
        </SettingRow>
        <SettingRow label="Only these commands" help="Leave empty for every member command (staff commands are never limited)." wide>
          <CommandsPicker catalog={catalog} value={where.value.commands} onChange={(c) => where.set({ commands: c })} empty="Every member command." />
        </SettingRow>
        <SettingRow label="Staff can use them anywhere">
          <ToggleSwitch enabled={where.value.staffBypass} onChange={(on) => where.set({ staffBypass: on })} label="Staff can use them anywhere" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="⏳ Cooldowns per role" description="How long someone waits between uses. With several roles, the shortest wait wins. The Everyone rule is for people with none of the roles. Staff (Manage Server) never wait.">
        <SettingRow label="Cooldowns">
          <ToggleSwitch enabled={cd.value.enabled} onChange={(on) => cd.set({ enabled: on })} label="Cooldowns" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {cd.value.rules.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => cd.set({ rules: cd.value!.rules.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={n} className={card}>
                <div className="grid gap-2 md:grid-cols-2">
                  <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => edit({ roleId: id || null })} placeholder="Everyone" />
                  <NumberInput label="Wait (seconds)" value={r.seconds} min={0} max={86400} onChange={(s) => edit({ seconds: s })} />
                </div>
                <CommandsPicker catalog={catalog} value={r.commands} onChange={(c) => edit({ commands: c })} empty="Every command." />
                <div>
                  <RemoveButton onClick={() => cd.set({ rules: cd.value!.rules.filter((_, i) => i !== n) })} label="Remove this cooldown" />
                </div>
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} disabled={cd.value.rules.length >= 25} onClick={() => cd.set({ rules: [...cd.value!.rules, { commands: [], roleId: null, seconds: 60 }] })}>
              + Add a cooldown
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="✂️ Short names" description="Shortcuts for commands, like /r for /rank. Each shortcut becomes a real command in your server with the same options.">
        <div className="flex flex-col gap-2 py-3">
          {aliases.map((a, n) => (
            <div key={n} className="grid items-center gap-2 md:grid-cols-[1fr_auto_1fr_auto]">
              <input className={input} maxLength={32} placeholder="Short name, e.g. r" value={a.alias} onChange={(e) => setAliases(aliases.map((x, i) => (i === n ? { ...x, alias: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") } : x)))} aria-label="Short name" />
              <span className="text-slate-500">runs</span>
              <select className={input} value={a.command} onChange={(e) => setAliases(aliases.map((x, i) => (i === n ? { ...x, command: e.target.value } : x)))} aria-label="Command">
                <option value="">Pick a command…</option>
                {(catalog?.commands ?? []).map((c) => (
                  <option key={c.name} value={c.name}>
                    /{c.name}
                  </option>
                ))}
              </select>
              <RemoveButton onClick={() => setAliases(aliases.filter((_, i) => i !== n))} label="Remove shortcut" />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} disabled={aliases.length >= 15} onClick={() => setAliases([...aliases, { alias: "", command: "" }])}>
              + Add a short name
            </button>
            <button
              type="button"
              className={btnBlue}
              onClick={async () => {
                setAliasMsg({ ok: true, text: "Updating Discord…" });
                try {
                  await alias.save();
                  const r = await api.syncCommandAliases(guildId);
                  setAliasMsg(r.problems.length ? { ok: false, text: r.problems.join(" · ") } : { ok: true, text: "Done. Shortcuts show up in Discord right away (restart Discord if not)." });
                } catch (e) {
                  setAliasMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't update." });
                }
              }}
            >
              Update shortcuts in Discord
            </button>
          </div>
          <Msg m={aliasMsg} />
        </div>
      </SettingsSection>

      <SettingsSection title="🟢 On-duty mode" description="Staff run /duty on to get a visible role (give it mod powers in Discord), and /duty off when done. It turns off by itself after the set hours.">
        <SettingRow label="On-duty mode">
          <ToggleSwitch enabled={duty.value.enabled} onChange={(on) => duty.set({ enabled: on })} label="On-duty mode" />
        </SettingRow>
        <SettingRow label="On-duty role" required>
          <RoleSelect guildId={guildId} value={duty.value.roleId} onChange={(id) => duty.set({ roleId: id || null })} placeholder="Pick a role" />
        </SettingRow>
        <SettingRow label="Who can go on duty" help="Members with Manage Server always can." wide>
          <RolesPicker guildId={guildId} value={duty.value.allowedRoleIds} onChange={(ids) => duty.set({ allowedRoleIds: ids })} />
        </SettingRow>
        <SettingRow label="Auto-off after (hours)">
          <NumberInput label="Hours" value={duty.value.hours} min={1} max={24} onChange={(h) => duty.set({ hours: h })} />
        </SettingRow>
        <SettingRow label="Post on/off in">
          <ChannelSelect guildId={guildId} value={duty.value.logChannelId} onChange={(id) => duty.set({ logChannelId: id || null })} placeholder="Nowhere" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="⏱️ Temporary powers" description={`Staff give someone a power for a while with /grant, like Move Members for an event host. Powers: ${Object.values(TEMP_POWERS).map((p) => p.label).join(", ")}. You can only give a power you have yourself.`}>
        <SettingRow label="Temporary powers">
          <ToggleSwitch enabled={powers.value.enabled} onChange={(on) => powers.set({ enabled: on })} label="Temporary powers" />
        </SettingRow>
        <SettingRow label="Longest time (hours)">
          <NumberInput label="Hours" value={powers.value.maxHours} min={1} max={72} onChange={(h) => powers.set({ maxHours: h })} />
        </SettingRow>
        <SettingRow label="Who can give powers" help="Members with Manage Server always can." wide>
          <RolesPicker guildId={guildId} value={powers.value.allowedRoleIds} onChange={(ids) => powers.set({ allowedRoleIds: ids })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🛂 Two-person approval" description="Risky commands wait until a second staff member taps Approve. The person who asked can't approve their own.">
        <SettingRow label="Two-person approval">
          <ToggleSwitch enabled={appr.value.enabled} onChange={(on) => appr.set({ enabled: on })} label="Two-person approval" />
        </SettingRow>
        <SettingRow label="Commands that need approval" required wide>
          <CommandsPicker catalog={catalog} value={appr.value.commands} onChange={(c) => appr.set({ commands: c })} empty="Pick commands, like /ban, /purge-user, /lockdown." />
        </SettingRow>
        <SettingRow label="Approvers" help="Members with Manage Server can always approve." wide>
          <RolesPicker guildId={guildId} value={appr.value.approverRoleIds} onChange={(ids) => appr.set({ approverRoleIds: ids })} />
        </SettingRow>
        <SettingRow label="Ask in" help="Empty = the channel the command was used in.">
          <ChannelSelect guildId={guildId} value={appr.value.channelId} onChange={(id) => appr.set({ channelId: id || null })} placeholder="Same channel" />
        </SettingRow>
        <SettingRow label="The owner skips approval">
          <ToggleSwitch enabled={appr.value.ownerSkips} onChange={(on) => appr.set({ ownerSkips: on })} label="The owner skips approval" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="📈 Command usage" description="Which commands get used, by who, and which nobody uses.">
        <Usage guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="⌨️ Commands" description="">
        <CommandList
          items={[
            { cmd: "/whocan channel member|role", what: "What they can and can't do there, and why" },
            { cmd: "/duty on · /duty off", what: "On-duty mode" },
            { cmd: "/grant power user power hours", what: "A power for a while · /grant list · /grant end" },
            { cmd: "/menu", what: "Members see only the commands they can use" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={combinedStatus(all.map((t) => t.status))} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

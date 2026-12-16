"use client";

import { useEffect, useState } from "react";
import { api, type RoleOrderRow } from "../../../../lib/api";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { DragList } from "../../../../components/ui/DragList";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { btnBlue, btnGhost, card, CommandList, input, Msg, RemoveButton, ToolHeader } from "../../../../components/tools/ToolBits";

const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v)) || 0));

function RoleOrder({ guildId }: { guildId: string }) {
  const [rows, setRows] = useState<RoleOrderRow[] | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const load = (r: RoleOrderRow[]) => {
    setRows(r);
    setOrder(r.filter((x) => x.movable).map((x) => x.id));
  };
  useEffect(() => {
    api
      .getRoleOrder(guildId)
      .then(load)
      .catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [guildId]);
  if (!rows) return <Msg m={msg} />;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const fixed = rows.filter((r) => !r.movable);
  const changed = order.join() !== rows.filter((x) => x.movable).map((x) => x.id).join();
  return (
    <div className="flex flex-col gap-3 py-3">
      {fixed.length > 0 && (
        <p className="text-xs text-slate-500">
          Not movable here (above Spartacus, or run by an app): {fixed.map((r) => r.name).join(", ")}
        </p>
      )}
      <DragList
        className="flex flex-col gap-1.5"
        ids={order}
        itemLabel={(id) => byId.get(id)?.name ?? id}
        onReorder={setOrder}
        renderItem={(id, handle) => {
          const r = byId.get(id);
          if (!r) return null;
          return (
            <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5">
              <button type="button" className="h-9 w-9 rounded-md bg-white/5 text-slate-400" {...handle}>
                ⋮⋮
              </button>
              <span className="h-3 w-3 rounded-full" style={{ background: r.color === "#000000" ? "#99aab5" : r.color }} />
              <span className="flex-1 text-sm text-slate-200">{r.name}</span>
              <span className="text-xs text-slate-500">{r.members} members</span>
            </div>
          );
        }}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className={btnBlue}
          disabled={busy || !changed}
          onClick={async () => {
            setBusy(true);
            try {
              load(await api.saveRoleOrder(guildId, order));
              setMsg({ ok: true, text: "Saved the new role order." });
            } catch (e) {
              setMsg({ ok: false, text: (e as Error).message });
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Save order"}
        </button>
        {changed && (
          <button type="button" className={btnGhost} onClick={() => setOrder(rows.filter((x) => x.movable).map((x) => x.id))}>
            Undo
          </button>
        )}
      </div>
      <Msg m={msg} />
    </div>
  );
}

export default function RoleToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const req = useTool(guildId, "roleRequirements");
  const color = useTool(guildId, "colorRoles");
  const linked = useTool(guildId, "linkedRoles");
  const groups = useTool(guildId, "pickOneGroups");
  const pings = useTool(guildId, "pingRequests");
  const time = useTool(guildId, "timeRoles");

  const all = [req, color, linked, groups, pings, time];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!req.value || !color.value || !linked.value || !groups.value || !pings.value || !time.value) return <p className="text-slate-400">Loading…</p>;
  const rv = req.value;
  const lv = linked.value;
  const gv = groups.value;
  const pv = pings.value;
  const tv = time.value;

  return (
    <div>
      <ToolHeader icon="🎭" title="Role Tools" description="Requirements for self-picked roles, linked roles, pick-one groups, custom name colors, ping requests, time-in-server roles, and drag-to-order. Plus /roles cleanup, danger and compare." />

      <SettingsSection title="🔒 Role requirements" description="Roles members pick for themselves (reaction roles, role buttons, onboarding) can need a level, days in the server, or another role first. If they don't qualify, the role is taken back and they get a DM saying why. Roles staff give by hand are kept (needs View Audit Log).">
        <SettingRow label="Role requirements">
          <ToggleSwitch enabled={rv.enabled} onChange={(on) => req.set({ enabled: on })} label="Role requirements" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {rv.rules.map((r, n) => {
            const edit = (p: Partial<typeof r>) => req.set({ rules: rv.rules.map((x, i) => (i === n ? { ...x, ...p } : x)) });
            return (
              <div key={n} className={card}>
                <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => edit({ roleId: id })} placeholder="The role" />
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                  Needs level <input type="number" className={`${input} w-20`} min={0} max={1000} value={r.minLevel} onChange={(e) => edit({ minLevel: num(e.target.value, 0, 1000) })} aria-label="Level needed" />
                  and <input type="number" className={`${input} w-20`} min={0} max={3650} value={r.minDays} onChange={(e) => edit({ minDays: num(e.target.value, 0, 3650) })} aria-label="Days needed" /> days in the server (0 = no need)
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                  and the role
                  <div className="min-w-[220px]">
                    <RoleSelect guildId={guildId} value={r.needRoleId} onChange={(id) => edit({ needRoleId: id || null })} placeholder="No other role needed" />
                  </div>
                </div>
                <div>
                  <RemoveButton onClick={() => req.set({ rules: rv.rules.filter((_, i) => i !== n) })} label="Remove this requirement" />
                </div>
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} onClick={() => req.set({ rules: [...rv.rules, { roleId: "", minLevel: 5, minDays: 0, needRoleId: null }] })}>
              + Add a requirement
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="🔗 Linked roles" description="Getting one role gives others too, and losing it takes them away. Example: FUBAR Member also gives Clan Chat.">
        <SettingRow label="Linked roles">
          <ToggleSwitch enabled={lv.enabled} onChange={(on) => linked.set({ enabled: on })} label="Linked roles" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {lv.rules.map((r, n) => {
            const edit = (p: Partial<typeof r>) => linked.set({ rules: lv.rules.map((x, i) => (i === n ? { ...x, ...p } : x)) });
            return (
              <div key={n} className={card}>
                <span className="text-sm text-slate-300">When someone gets</span>
                <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => edit({ roleId: id })} placeholder="This role" />
                <span className="text-sm text-slate-300">also give</span>
                <RolesPicker guildId={guildId} value={r.alsoGive} onChange={(ids) => edit({ alsoGive: ids })} />
                <div>
                  <RemoveButton onClick={() => linked.set({ rules: lv.rules.filter((_, i) => i !== n) })} label="Remove this link" />
                </div>
              </div>
            );
          })}
          <p className="text-xs text-slate-500">A link is only saved once it has a role and at least one role to also give.</p>
          <div>
            <button type="button" className={btnGhost} onClick={() => linked.set({ rules: [...lv.rules, { roleId: "", alsoGive: [] }] })}>
              + Add a link
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="☝️ Pick-one groups" description="Only one role from a group at a time, like a region or team. Picking a new one takes the old one away.">
        <SettingRow label="Pick-one groups">
          <ToggleSwitch enabled={gv.enabled} onChange={(on) => groups.set({ enabled: on })} label="Pick-one groups" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {gv.groups.map((g, n) => {
            const edit = (p: Partial<typeof g>) => groups.set({ groups: gv.groups.map((x, i) => (i === n ? { ...x, ...p } : x)) });
            return (
              <div key={n} className={card}>
                <input className={input} placeholder="Group name, e.g. Region" maxLength={40} value={g.name} onChange={(e) => edit({ name: e.target.value })} aria-label="Group name" />
                <RolesPicker guildId={guildId} value={g.roleIds} onChange={(ids) => edit({ roleIds: ids })} />
                <div>
                  <RemoveButton onClick={() => groups.set({ groups: gv.groups.filter((_, i) => i !== n) })} label="Remove this group" />
                </div>
              </div>
            );
          })}
          <p className="text-xs text-slate-500">A group needs at least 2 roles to be saved.</p>
          <div>
            <button type="button" className={btnGhost} onClick={() => groups.set({ groups: [...gv.groups, { name: "", roleIds: [] }] })}>
              + Add a group
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="🎨 Custom name colors" description="Members pick their own name color with /color set #ff7a00. Spartacus makes and manages a personal color role, and removes it if they lose the perk.">
        <SettingRow label="Custom colors">
          <ToggleSwitch enabled={color.value.enabled} onChange={(on) => color.set({ enabled: on })} label="Custom colors" />
        </SettingRow>
        <SettingRow label="Who can use it" help="Leave empty for server boosters only. Staff with Manage Roles can always use it." wide>
          <RolesPicker guildId={guildId} value={color.value.allowedRoleIds} onChange={(ids) => color.set({ allowedRoleIds: ids })} empty="Server boosters." />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="📣 Ping requests" description="Members use /ping to ping a role like LFG, with a wait between pings or staff approval. Spartacus needs Mention @everyone, or the roles must be pingable.">
        <SettingRow label="Ping requests">
          <ToggleSwitch enabled={pv.enabled} onChange={(on) => pings.set({ enabled: on })} label="Ping requests" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {pv.roles.map((r, n) => {
            const edit = (p: Partial<typeof r>) => pings.set({ roles: pv.roles.map((x, i) => (i === n ? { ...x, ...p } : x)) });
            return (
              <div key={n} className={card}>
                <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => edit({ roleId: id })} placeholder="Role members can ping" />
                <div className="flex flex-wrap items-center gap-4 text-sm text-slate-300">
                  <label className="flex items-center gap-2">
                    Wait <input type="number" className={`${input} w-20`} min={0} max={1440} value={r.cooldownMinutes} onChange={(e) => edit({ cooldownMinutes: num(e.target.value, 0, 1440) })} aria-label="Minutes between pings" /> minutes between pings
                  </label>
                  <label className="flex items-center gap-2">
                    <ToggleSwitch enabled={r.needsApproval} onChange={(on) => edit({ needsApproval: on })} label="Staff approve each ping" size="sm" />
                    Staff approve each ping
                  </label>
                </div>
                <div>
                  <RemoveButton onClick={() => pings.set({ roles: pv.roles.filter((_, i) => i !== n) })} label="Remove this role" />
                </div>
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} onClick={() => pings.set({ roles: [...pv.roles, { roleId: "", cooldownMinutes: 30, needsApproval: false }] })}>
              + Add a role
            </button>
          </div>
        </div>
        <SettingRow label="Approval channel" help="Where ping requests that need approval go.">
          <ChannelSelect guildId={guildId} value={pv.approvalChannelId} onChange={(id) => pings.set({ approvalChannelId: id || null })} placeholder="Pick a staff channel" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="📆 Time-in-server roles" description="Roles given by themselves after time in the server, like Regular after 30 days. Checked every hour.">
        <SettingRow label="Time-in-server roles">
          <ToggleSwitch enabled={tv.enabled} onChange={(on) => time.set({ enabled: on })} label="Time-in-server roles" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {tv.rules.map((r, n) => {
            const edit = (p: Partial<typeof r>) => time.set({ rules: tv.rules.map((x, i) => (i === n ? { ...x, ...p } : x)) });
            return (
              <div key={n} className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                After <input type="number" className={`${input} w-20`} min={1} max={3650} value={r.days} onChange={(e) => edit({ days: num(e.target.value, 1, 3650) })} aria-label="Days" /> days, give
                <div className="min-w-[220px]">
                  <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => edit({ roleId: id })} placeholder="Pick a role" />
                </div>
                <RemoveButton onClick={() => time.set({ rules: tv.rules.filter((_, i) => i !== n) })} label="Remove" />
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} onClick={() => time.set({ rules: [...tv.rules, { roleId: "", days: 30 }] })}>
              + Add a role
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="↕️ Role order" description="Drag roles into the order you want, then Save. Higher roles win for name color and can manage the roles below them.">
        <RoleOrder guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="⌨️ Commands">
        <CommandList
          items={[
            { cmd: "/roles cleanup", what: "roles nobody has and roles that look like duplicates, with a delete menu (Manage Roles)" },
            { cmd: "/roles danger", what: "every role and how many people can ban, kick, delete channels or have Admin" },
            { cmd: "/roles compare", what: "which permissions one role has that another doesn't" },
            { cmd: "/color set", what: "members pick their own name color (when switched on above)" },
            { cmd: "/ping", what: "members ask to ping a role listed above" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={combinedStatus(all.map((t) => t.status))} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

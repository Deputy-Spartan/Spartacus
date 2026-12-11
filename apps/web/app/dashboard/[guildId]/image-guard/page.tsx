"use client";

import { useEffect, useRef, useState } from "react";
import { IMAGE_GUARD_MAX_APPROVED, type ImageGuardMode, type ImageGuardSettings, type ImageGuardVerdict } from "@spartacus/shared";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { PickPictureButton, UploadPictureButton } from "../../../../components/ui/ImageUrlField";
import { api, type DiscordChannels, type DiscordRoleOption } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";

const MODES: Array<{ id: ImageGuardMode; name: string; help: string }> = [
  { id: "look", name: "Looks", help: "Keeps pictures that look like an approved one. Resized or recompressed copies still pass; crops and edits don't." },
  { id: "words", name: "Words", help: "Keeps pictures that have your wording on them, read with AI. Crops and screenshots still pass." },
  { id: "both", name: "Both", help: "The picture must look like an approved one and have the wording. Hardest to fool." },
];

const chip = "inline-flex items-center gap-1 rounded-full border border-white/10 bg-base-950 pl-3 pr-1 py-1 text-sm";
const x = "w-6 h-6 rounded-full text-slate-500 hover:text-rose-300";

function strictnessWord(n: number) {
  if (n <= 4) return "Very strict: almost an exact copy";
  if (n <= 12) return "Recommended: copies that were resized or recompressed pass";
  return "Loose: similar-looking pictures may pass";
}

function TestBox({ guildId, settings, saveFirst }: { guildId: string; settings: ImageGuardSettings; saveFirst: () => Promise<void> }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImageGuardVerdict | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(file: File) {
    setError(null);
    setResult(null);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
    setBusy(true);
    try {
      await saveFirst();
      setResult(await api.testImageGuard(guildId, file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The test didn't work. Try again.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <NeonCard>
      <p className="font-medium">Test a picture</p>
      <p className="text-xs text-slate-500 mt-0.5 mb-3">Runs the bot's real check on a picture without posting it. Your changes save first, so this uses what's on screen.</p>
      <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="neon-button-sm disabled:opacity-50">
        {busy ? "Checking…" : "📤 Choose a picture to test"}
      </button>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} />
      {error && <p className="text-xs text-rose-400 mt-2">{error}</p>}

      {preview && (
        <div className="mt-4 rounded-lg bg-[#313338] p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="The picture being tested" className={`max-h-56 rounded-md transition ${result && !result.keep ? "opacity-40 grayscale blur-[2px]" : ""}`} />
          {result && (
            <div className="mt-3 grid gap-1.5">
              <span className={`w-fit rounded-full px-2.5 py-0.5 text-xs font-bold ${result.keep ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                {result.keep ? "✅ Would be kept" : "🗑️ Would be deleted"}
              </span>
              {result.notes.map((n) => (
                <p key={n} className="text-xs text-slate-300">
                  {n}
                </p>
              ))}
              {result.wordsRead !== null && (
                <p className="text-xs text-slate-400">
                  Words it read: <span className="text-slate-200">{result.wordsRead || "none"}</span>
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {!settings.channelIds.length && <p className="text-xs text-amber-300 mt-3">Add a channel above too, or nothing is guarded in Discord yet.</p>}
    </NeonCard>
  );
}

export default function ImageGuardPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const [s, setS] = useState<ImageGuardSettings | null>(null);
  const [channels, setChannels] = useState<DiscordChannels | null>(null);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);

  useEffect(() => {
    api.getImageGuard(guildId).then(setS);
    api.getDiscordChannels(guildId).then(setChannels).catch(() => null);
    api.getDiscordRoles(guildId).then(setRoles).catch(() => null);
  }, [guildId]);

  async function save() {
    if (!s) return;
    await api.saveImageGuard(guildId, s);
  }
  const autoSave = useAutoSave(s, save, 800);

  if (!s) return <p className="text-slate-400">Loading…</p>;
  const set = (p: Partial<ImageGuardSettings>) => setS({ ...s, ...p });
  const usesLook = s.mode !== "words";
  const usesWords = s.mode !== "look";
  const channelName = (id: string) => {
    const t = channels?.textChannels.find((c) => c.id === id);
    if (t) return `#${t.name}`;
    const c = channels?.categories.find((c) => c.id === id);
    return c ? `📁 ${c.name}` : "#channel";
  };
  const addChannel = (id: string) => id && !s.channelIds.includes(id) && set({ channelIds: [...s.channelIds, id] });
  const addPicture = (url: string) => url && !s.approved.includes(url) && s.approved.length < IMAGE_GUARD_MAX_APPROVED && set({ approved: [...s.approved, url] });

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="IMAGE_GUARD"
        title="Image Guard"
        description="In the channels you pick, every picture that isn't your approved picture is deleted. Text messages, videos and files are left alone."
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-4 items-start">
        <div>
          <SettingsSection title="1. Where it guards">
            <SettingRow label="Channels" required wide help="Pick channels, or a whole category to guard every channel in it.">
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {s.channelIds.map((id) => (
                    <span key={id} className={chip}>
                      {channelName(id)}
                      <button type="button" aria-label="Remove channel" className={x} onClick={() => set({ channelIds: s.channelIds.filter((c) => c !== id) })}>
                        ×
                      </button>
                    </span>
                  ))}
                  {!s.channelIds.length && <span className="text-xs text-slate-500">No channels yet.</span>}
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <ChannelSelect guildId={guildId} value={null} showCurrent={false} placeholder="＋ Add a channel…" onChange={addChannel} />
                  <ChannelSelect guildId={guildId} value={null} showCurrent={false} kind="category" placeholder="＋ Add a category…" onChange={addChannel} />
                </div>
              </div>
            </SettingRow>
          </SettingsSection>

          <SettingsSection title="2. What's allowed">
            <SettingRow label="Approved pictures" required={usesLook} wide help={`Upload the picture members are allowed to post. Add other versions of it if you have them (up to ${IMAGE_GUARD_MAX_APPROVED}).`}>
              <div className="grid gap-3">
                <div className="flex flex-wrap gap-3">
                  {s.approved.map((url) => (
                    <div key={url} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="Approved picture" className="h-24 w-40 object-cover rounded-lg border-2 border-emerald-400/60" />
                      <button
                        type="button"
                        aria-label="Remove this picture"
                        onClick={() => set({ approved: s.approved.filter((u) => u !== url) })}
                        className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-base-950 border border-white/20 text-slate-300 hover:text-rose-300"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {!s.approved.length && <p className="text-xs text-slate-500">No approved picture yet.</p>}
                </div>
                {s.approved.length < IMAGE_GUARD_MAX_APPROVED && (
                  <div className="flex gap-2 h-9">
                    <UploadPictureButton guildId={guildId} onUploaded={addPicture} />
                    <PickPictureButton guildId={guildId} onPick={addPicture} />
                  </div>
                )}
              </div>
            </SettingRow>

            <SettingRow label="Match by" wide help={MODES.find((m) => m.id === s.mode)?.help}>
              <div className="flex flex-wrap gap-1.5">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={s.mode === m.id}
                    onClick={() => set({ mode: m.id })}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold border ${s.mode === m.id ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:text-white"}`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            </SettingRow>

            {usesWords && (
              <SettingRow label="Required wording" required help="The words that are always on the picture. Capitals, spaces and punctuation don't matter." tip="Read with AI (Claude Haiku). Each picture checked counts toward AI Usage, and Spartacus needs its AI key set. If the words can't be read, nothing is deleted.">
                <input className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-base" value={s.words} maxLength={200} placeholder="OG CHECK-IN" onChange={(e) => set({ words: e.target.value })} />
              </SettingRow>
            )}

            {usesLook && (
              <SettingRow label="Strictness" help={`${s.strictness} of 64 may differ. ${strictnessWord(s.strictness)}.`} tip="Every picture is turned into a 64-part fingerprint. This is how many parts may differ from an approved picture. Use Test a picture to see the number for your own pictures.">
                <input type="range" min={0} max={24} value={s.strictness} aria-label="Strictness" onChange={(e) => set({ strictness: Number(e.target.value) })} className="w-full accent-[rgb(var(--accent-rgb))]" />
              </SettingRow>
            )}
          </SettingsSection>

          <SettingsSection title="3. Who it skips">
            <SettingRow label="Staff can post anything" help="Members with Manage Messages aren't checked. Leave off while you test.">
              <ToggleSwitch enabled={s.staffExempt} onChange={(staffExempt) => set({ staffExempt })} label="Staff can post anything" />
            </SettingRow>
            <SettingRow label="Roles that can post anything" wide>
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {s.exemptRoleIds.map((id) => (
                    <span key={id} className={chip}>
                      @{roles.find((r) => r.id === id)?.name ?? "role"}
                      <button type="button" aria-label="Remove role" className={x} onClick={() => set({ exemptRoleIds: s.exemptRoleIds.filter((r) => r !== id) })}>
                        ×
                      </button>
                    </span>
                  ))}
                  {!s.exemptRoleIds.length && <span className="text-xs text-slate-500">None.</span>}
                </div>
                <RoleSelect guildId={guildId} value={null} placeholder="＋ Add a role…" onChange={(id) => id && !s.exemptRoleIds.includes(id) && set({ exemptRoleIds: [...s.exemptRoleIds, id] })} />
              </div>
            </SettingRow>
          </SettingsSection>

          <SettingsSection title="4. When it deletes">
            <SettingRow label="Tell the member" help="Posts a short notice in the channel, then removes it.">
              <ToggleSwitch enabled={s.warn} onChange={(warn) => set({ warn })} label="Tell the member" />
            </SettingRow>
            {s.warn && (
              <>
                <SettingRow label="Notice" wide help="{user} becomes their mention.">
                  <input className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-base" value={s.warnText} maxLength={500} onChange={(e) => set({ warnText: e.target.value })} />
                </SettingRow>
                <SettingRow label="Remove the notice after (seconds)">
                  <NumberInput label="Seconds" value={s.warnSeconds} min={3} max={60} onChange={(warnSeconds) => set({ warnSeconds })} />
                </SettingRow>
              </>
            )}
            <SettingRow label="Log channel" help="Each deleted picture is logged here with the reason.">
              <ChannelSelect guildId={guildId} value={s.logChannelId} onChange={(logChannelId) => set({ logChannelId })} />
            </SettingRow>
          </SettingsSection>
        </div>

        <div className="xl:sticky xl:top-4">
          <TestBox guildId={guildId} settings={s} saveFirst={save} />
        </div>
      </div>

      <SaveStatus status={autoSave} onSave={save} />
    </div>
  );
}

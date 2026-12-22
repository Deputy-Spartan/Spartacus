// Multi-part Polls: a vote in parts, where each answer can lead to a
// different next question, and any part can take a written answer.
// Each "then" only points to a later part (or Finish), so a vote can
// never loop back on itself.

import { wipTextKey } from "./writeInPolls";

export const MP_MAX_PARTS = 10;
export const MP_MAX_BUTTONS = 5; // one Discord row, counting "write your own"
export const MP_MAX = 25; // polls kept per server
export const MP_CLOSE_HOURS = [0, 6, 12, 24, 48, 72, 168] as const;

export type MpNext = string; // a part id, or "end"
export interface MpOption {
  emoji: string;
  label: string;
  next: MpNext;
}
export interface MpPart {
  id: string;
  q: string;
  options: MpOption[];
  writeIn: boolean;
  writeLabel: string;
  writeNext: MpNext;
}
export type MpResults = "live" | "closed" | "staff";
export interface MpInput {
  title: string;
  intro: string;
  channelId: string;
  parts: MpPart[];
  results: MpResults;
  change: boolean;
  names: boolean;
  closeHours: number;
  pingRoleIds: string[];
  color: string;
}
/** One answer on someone's path: a button (label) or a written answer (text). */
export interface MpAnswer {
  partId: string;
  label?: string;
  text?: string;
}
export interface MpVoteRow {
  userId: string;
  name: string;
  answers: MpAnswer[];
}

const SNOWFLAKE = /^\d{15,21}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const mpMaxOptions = (p: Pick<MpPart, "writeIn">) => (p.writeIn ? MP_MAX_BUTTONS - 1 : MP_MAX_BUTTONS);

/** Points every "then" forward (or to Finish) and trims extra buttons. */
export function mpFixLinks(parts: MpPart[]): MpPart[] {
  const index = new Map(parts.map((p, i) => [p.id, i]));
  return parts.map((p, i) => {
    const ok = (t: string) => t === "end" || (index.get(t) ?? -1) > i;
    const fallback = parts[i + 1]?.id ?? "end";
    return {
      ...p,
      options: p.options.slice(0, mpMaxOptions(p)).map((o) => ({ ...o, next: ok(o.next) ? o.next : fallback })),
      writeNext: ok(p.writeNext) ? p.writeNext : fallback,
    };
  });
}

/** Where each part is reached from: "Part 1 · Wednesday". */
export function mpCameFrom(parts: MpPart[], id: string): string[] {
  const out: string[] = [];
  parts.forEach((p, i) => {
    p.options.forEach((o) => o.next === id && out.push(`Part ${i + 1} · ${o.label || "(blank)"}`));
    if (p.writeIn && p.writeNext === id) out.push(`Part ${i + 1} · ✏️ written answer`);
  });
  return out;
}

export function mpProblems(parts: MpPart[]): string[] {
  const out: string[] = [];
  if (!parts.length) out.push("Add at least one part.");
  parts.forEach((p, i) => {
    if (!p.q.trim()) out.push(`Part ${i + 1} has no question.`);
    if (!p.options.length && !p.writeIn) out.push(`Part ${i + 1} needs a button or "write your own".`);
    if (p.options.some((o) => !o.label.trim())) out.push(`Part ${i + 1} has a blank button.`);
    if (new Set(p.options.map((o) => o.label.trim().toLowerCase())).size < p.options.length) out.push(`Part ${i + 1} has two buttons with the same words.`);
    if (i > 0 && !mpCameFrom(parts, p.id).length) out.push(`Nothing leads to Part ${i + 1}, so nobody will see it.`);
  });
  return out;
}

/** The most questions one person can be asked. */
export function mpLongest(parts: MpPart[], id = parts[0]?.id ?? "end", depth = 0): number {
  if (id === "end" || depth > MP_MAX_PARTS) return 0;
  const p = parts.find((x) => x.id === id);
  if (!p) return 0;
  const nexts = [...p.options.map((o) => o.next), ...(p.writeIn ? [p.writeNext] : [])];
  return 1 + Math.max(0, ...nexts.map((n) => mpLongest(parts, n, depth + 1)));
}

export function cleanMpParts(raw: unknown): MpPart[] {
  const list = Array.isArray(raw) ? raw.slice(0, MP_MAX_PARTS) : [];
  const seen = new Set<string>();
  const parts = list.map((r, i) => {
    const p = r && typeof r === "object" ? (r as Record<string, unknown>) : {};
    let id = typeof p.id === "string" && /^[a-z0-9]{1,12}$/i.test(p.id) ? p.id : `p${i + 1}`;
    while (seen.has(id)) id = `${id}x`.slice(-12);
    seen.add(id);
    const options = (Array.isArray(p.options) ? p.options : []).slice(0, MP_MAX_BUTTONS).map((o) => {
      const x = o && typeof o === "object" ? (o as Record<string, unknown>) : {};
      return { emoji: str(x.emoji, 40), label: str(x.label, 80), next: typeof x.next === "string" ? x.next : "end" };
    });
    return {
      id,
      q: str(p.q, 100),
      options,
      writeIn: p.writeIn === true,
      writeLabel: str(p.writeLabel, 80) || "Write my own",
      writeNext: typeof p.writeNext === "string" ? p.writeNext : "end",
    };
  });
  return mpFixLinks(parts);
}

/** Checks and tidies a poll from the dashboard. Returns the poll, or a sentence saying what's wrong. */
export function cleanMpInput(b: Record<string, unknown>): MpInput | string {
  const parts = cleanMpParts(b.parts);
  const problems = mpProblems(parts);
  if (problems.length) return problems[0];
  const channelId = typeof b.channelId === "string" && SNOWFLAKE.test(b.channelId) ? b.channelId : "";
  if (!channelId) return "Pick a channel to post it in.";
  const title = str(b.title, 200);
  if (!title) return "Give the poll a title.";
  const hours = Number(b.closeHours);
  return {
    title,
    intro: str(b.intro, 2000),
    channelId,
    parts,
    results: b.results === "closed" || b.results === "staff" ? b.results : "live",
    change: b.change !== false,
    names: b.names !== false,
    closeHours: MP_CLOSE_HOURS.includes(hours as (typeof MP_CLOSE_HOURS)[number]) ? hours : 0,
    pingRoleIds: (Array.isArray(b.pingRoleIds) ? b.pingRoleIds : []).filter((id): id is string => typeof id === "string" && SNOWFLAKE.test(id)).slice(0, 10),
    color: /^#[0-9a-f]{6}$/i.test(String(b.color)) ? String(b.color) : "#f2b33d",
  };
}

/** Walks someone's answers so far. Returns the part they're on next, or null when they're done (or the path broke). */
export function mpCurrentPart(parts: MpPart[], answers: MpAnswer[]): MpPart | null {
  let id = parts[0]?.id ?? "end";
  for (const a of answers) {
    const p = parts.find((x) => x.id === id);
    if (!p || a.partId !== id) return null;
    if (a.text !== undefined) id = p.writeNext;
    else id = p.options.find((o) => o.label === a.label)?.next ?? "end";
  }
  return id === "end" ? null : (parts.find((x) => x.id === id) ?? null);
}

/** Written answers that mean the same thing ("friday", "Friday!") count as one. */
export const mpTextKey = (s: string) => wipTextKey(s);

export interface MpPartTally {
  partId: string;
  total: number;
  options: Array<{ label: string; emoji: string; count: number; who: string[] }>;
  written: Array<{ shown: string; count: number; who: string[] }>;
}

export function mpTally(parts: MpPart[], votes: MpVoteRow[]): MpPartTally[] {
  return parts.map((p) => {
    const options = p.options.map((o) => ({ label: o.label, emoji: o.emoji, count: 0, who: [] as string[] }));
    const written = new Map<string, { shown: string; count: number; who: string[] }>();
    let total = 0;
    for (const v of votes)
      for (const a of v.answers) {
        if (a.partId !== p.id) continue;
        total++;
        if (a.text !== undefined) {
          const k = mpTextKey(a.text);
          const w = written.get(k) ?? { shown: a.text.trim(), count: 0, who: [] };
          w.count++;
          w.who.push(v.name);
          written.set(k, w);
        } else {
          const o = options.find((x) => x.label === a.label);
          if (o) {
            o.count++;
            o.who.push(v.name);
          }
        }
      }
    return { partId: p.id, total, options, written: [...written.values()].sort((a, b) => b.count - a.count) };
  });
}

const bar = (n: number, of: number) => {
  const f = of ? Math.round((n / of) * 8) : 0;
  return "▰".repeat(f) + "▱".repeat(8 - f);
};

/** The results as embed fields (one per part). */
export function mpResultFields(parts: MpPart[], tally: MpPartTally[]): Array<{ name: string; value: string }> {
  return parts.map((p, i) => {
    const t = tally[i];
    if (!t?.total) return { name: p.q.slice(0, 256), value: "No answers yet" };
    const lines = t.options.map((o) => `${o.emoji ? o.emoji + " " : ""}${o.label}  \`${bar(o.count, t.total)}\` ${o.count}`);
    if (t.written.length) {
      const shown = t.written.slice(0, 8).map((w) => `${w.shown}${w.count > 1 ? ` ×${w.count}` : ""}`);
      lines.push(`✏️ ${shown.join(", ")}${t.written.length > 8 ? ` +${t.written.length - 8} more` : ""}`);
    }
    return { name: p.q.slice(0, 256), value: lines.join("\n").slice(0, 1024) };
  });
}

export function mpAnswerText(a: MpAnswer): string {
  return a.text !== undefined ? `✏️ “${a.text}”` : (a.label ?? "");
}

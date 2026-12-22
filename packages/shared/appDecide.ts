// Applications › Who decides. "Final say" roles accept or deny on their own.
// "Needs a check" roles (like Trial Mod) only make a call: nothing happens
// to the applicant until a final-say role confirms or overrules it. A short
// reason can be required, with a minimum word count.

export type AppDecision = "accept" | "deny";
export type AppTier = "final" | "trial";

export interface AppDecide {
  finalRoleIds: string[];
  trialRoleIds: string[];
  pingFinal: boolean; // ping the final-say roles when a trial call is waiting
  tellTrial: boolean; // DM the trial mod when their call is confirmed or overruled
  oneTrial: boolean; // one trial call per application (off: every trial mod can add theirs)
  reasonOn: boolean;
  reasonFor: "both" | AppDecision;
  reasonWho: "all" | "trial";
  minWords: number;
  enforce: boolean; // too short is sent back instead of marked ⚠️
  toApplicant: "never" | "deny" | "both";
}

/** One trial call, saved on the application. */
export interface AppCall {
  by: string;
  byName: string;
  decision: AppDecision;
  reason: string;
  short: boolean;
  at: string;
}

export const APP_DECIDE_DEFAULT: AppDecide = {
  finalRoleIds: [],
  trialRoleIds: [],
  pingFinal: true,
  tellTrial: true,
  oneTrial: true,
  reasonOn: false,
  reasonFor: "both",
  reasonWho: "all",
  minWords: 15,
  enforce: true,
  toApplicant: "deny",
};

const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^\d{15,21}$/.test(x)).slice(0, 25) : []);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

export function cleanAppDecide(raw: unknown): AppDecide {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = APP_DECIDE_DEFAULT;
  const finalRoleIds = ids(r.finalRoleIds);
  const min = Math.round(Number(r.minWords));
  return {
    finalRoleIds,
    // A role can only be in one list: final say wins.
    trialRoleIds: ids(r.trialRoleIds).filter((id) => !finalRoleIds.includes(id)),
    pingFinal: bool(r.pingFinal, d.pingFinal),
    tellTrial: bool(r.tellTrial, d.tellTrial),
    oneTrial: bool(r.oneTrial, d.oneTrial),
    reasonOn: bool(r.reasonOn, d.reasonOn),
    reasonFor: r.reasonFor === "accept" || r.reasonFor === "deny" ? r.reasonFor : "both",
    reasonWho: r.reasonWho === "trial" ? "trial" : "all",
    minWords: Number.isFinite(min) ? Math.max(0, Math.min(200, min)) : d.minWords,
    enforce: bool(r.enforce, d.enforce),
    toApplicant: r.toApplicant === "never" || r.toApplicant === "both" ? r.toApplicant : "deny",
  };
}

/** Server managers always have the final say; otherwise it's by role. */
export function appTierOf(d: AppDecide, memberRoleIds: string[], managesServer: boolean): AppTier | null {
  if (managesServer || memberRoleIds.some((id) => d.finalRoleIds.includes(id))) return "final";
  if (memberRoleIds.some((id) => d.trialRoleIds.includes(id))) return "trial";
  return null;
}

export function appNeedsReason(d: AppDecide, tier: AppTier, decision: AppDecision): boolean {
  return d.reasonOn && (d.reasonWho === "all" || tier === "trial") && (d.reasonFor === "both" || d.reasonFor === decision);
}

export const appReasonWords = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export function cleanAppCalls(raw: unknown): AppCall[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((c): c is AppCall => !!c && typeof c === "object" && typeof (c as AppCall).by === "string" && ((c as AppCall).decision === "accept" || (c as AppCall).decision === "deny"))
    .slice(0, 25);
}

export const flipDecision = (d: AppDecision): AppDecision => (d === "accept" ? "deny" : "accept");

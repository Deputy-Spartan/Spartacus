// Posts & Stats › Questionnaires: a post with up to 5 questions and an Answer
// button. Answers collect in one embed per questionnaire that the bot keeps
// editing: shown to everyone (under the post) and/or as a staff copy.

export const QN_MAX_QUESTIONS = 5; // Discord: 5 boxes in one pop-up
export const QN_LIMITS = { title: 256, intro: 2000, question: 45, button: 80, long: 1000, short: 100 };
export const QN_MAX_OPEN = 25; // questionnaires kept per server
export const QN_COLORS = ["#4a95ff", "#e0a91e", "#3ecf8e", "#ff6b6b", "#9b59b6", "#eb459e"];

export interface QnQuestion {
  q: string;
  long: boolean; // big box (1000) or one line (100)
}

export interface QnInput {
  title: string;
  intro: string;
  questions: QnQuestion[];
  button: string;
  color: string;
  channelId: string;
  staffChannelId: string | null; // the staff copy (with names); optional
  show: "everyone" | "hidden";
  oneEach: boolean; // answering again changes your answer
  locked: boolean; // answers can't be changed (implies one each)
  names: boolean; // the public embed shows names
  showCount: boolean; // the post shows how many answers so far
  dmCopy: boolean; // DM people a copy of what they answered
  live: boolean; // the embeds update with every answer (off = only when staff press Update now)
  pingRoleIds: string[]; // roles pinged once when it's posted
  pingAll: "everyone" | "here" | null;
}

export const QN_DEFAULTS: QnInput = {
  title: "",
  intro: "",
  questions: [{ q: "", long: true }],
  button: "Answer",
  color: QN_COLORS[0],
  channelId: "",
  staffChannelId: null,
  show: "everyone",
  oneEach: true,
  locked: false,
  names: true,
  showCount: true,
  dmCopy: false,
  live: true,
  pingRoleIds: [],
  pingAll: null,
};

const SNOWFLAKE = /^\d{15,25}$/;

// The input from the dashboard, cleaned. A string is the problem, in plain words.
export function cleanQnInput(raw: Record<string, unknown>): QnInput | string {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const title = str(raw.title);
  const intro = str(raw.intro);
  const qs = (Array.isArray(raw.questions) ? raw.questions : [])
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .map((x) => ({ q: str(x.q), long: x.long !== false }))
    .filter((x) => x.q);
  if (!title) return "Give it a title.";
  if (title.length > QN_LIMITS.title) return `The title is ${title.length - QN_LIMITS.title} characters too long.`;
  if (intro.length > QN_LIMITS.intro) return `The note is ${intro.length - QN_LIMITS.intro} characters too long.`;
  if (!qs.length) return "Add at least one question.";
  if (qs.length > QN_MAX_QUESTIONS) return `A questionnaire can have ${QN_MAX_QUESTIONS} questions at most (Discord's limit for one pop-up).`;
  const longQ = qs.findIndex((x) => x.q.length > QN_LIMITS.question);
  if (longQ >= 0) return `Question ${longQ + 1} is ${qs[longQ].q.length - QN_LIMITS.question} characters too long. Discord allows ${QN_LIMITS.question} for a question in the pop-up.`;
  const channelId = str(raw.channelId);
  if (!SNOWFLAKE.test(channelId)) return "Pick the channel to post it in.";
  const staff = str(raw.staffChannelId);
  const staffChannelId = SNOWFLAKE.test(staff) ? staff : null;
  if (staffChannelId === channelId) return "Pick a different channel for the staff copy, so hidden answers stay hidden.";
  const show = raw.show === "hidden" ? "hidden" : "everyone";
  const color = typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color.toLowerCase() : QN_DEFAULTS.color;
  const locked = bool(raw.locked, false);
  return {
    title,
    intro,
    questions: qs,
    button: str(raw.button).slice(0, QN_LIMITS.button) || "Answer",
    color,
    channelId,
    staffChannelId,
    show,
    oneEach: locked || bool(raw.oneEach, true),
    locked,
    names: bool(raw.names, true),
    showCount: bool(raw.showCount, true),
    dmCopy: bool(raw.dmCopy, false),
    live: bool(raw.live, true),
    pingRoleIds: (Array.isArray(raw.pingRoleIds) ? raw.pingRoleIds : []).map(String).filter((id, i, a) => SNOWFLAKE.test(id) && a.indexOf(id) === i).slice(0, 10),
    pingAll: raw.pingAll === "everyone" || raw.pingAll === "here" ? raw.pingAll : null,
  };
}

export interface QnAnswerRow {
  userId: string;
  name: string;
  texts: string[];
  edited: boolean;
}

export interface QnField {
  name: string;
  value: string;
}

// A line between people, so each one's answers stand apart.
export const QN_DIVIDER = "▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬";

// One person's answers as one embed field: a divider on top, then who it is as
// a highlighted @mention (mentions in embeds never ping), then each question
// in bold with the answer quoted under it.
export function qnAnswerField(questions: QnQuestion[], a: QnAnswerRow, n: number, withName: boolean): QnField {
  const who = withName && /^\d{15,25}$/.test(a.userId) ? `**${n}.** <@${a.userId}>${a.edited ? " *(changed)*" : ""}` : `**Answer #${n}**`;
  const quote = (t: string) => (t.trim() || "—").split("\n").map((l) => `> ${l}`).join("\n");
  let value = [who, ...questions.map((q, i) => `**${q.q}**\n${quote(a.texts[i] ?? "")}`)].join("\n");
  if (value.length > 1024) value = value.slice(0, 1023) + "…";
  return { name: QN_DIVIDER, value };
}

// The answers embed's fields: the newest 25 people (Discord's limit), and fewer
// if they'd go over Discord's 6000 characters for one message. `hidden` is how
// many didn't fit (all of them are on the dashboard).
export function qnAnswerFields(questions: QnQuestion[], answers: QnAnswerRow[], withName: boolean, titleLen = 0): { fields: QnField[]; hidden: number } {
  const shown = answers.slice(-25);
  const fields = shown.map((a, i) => qnAnswerField(questions, a, answers.length - shown.length + i + 1, withName));
  const total = () => titleLen + 300 + fields.reduce((s, f) => s + f.name.length + f.value.length, 0);
  while (fields.length && total() > 5800) fields.shift();
  return { fields, hidden: answers.length - fields.length };
}

// The words under the answers embed.
export function qnAnswersFooter(o: { count: number; hidden: number; staff: boolean; show: "everyone" | "hidden"; locked: boolean; open: boolean }) {
  const bits = [`${o.count} answer${o.count === 1 ? "" : "s"}`];
  if (o.hidden > 0) bits.push(`showing the newest ${o.count - o.hidden}, all of them are on the dashboard`);
  if (o.staff) bits.push(o.show === "everyone" ? "also shown to everyone" : "hidden from members");
  if (o.locked) bits.push("locked");
  if (!o.open) bits.push("closed");
  return bits.join(" · ");
}

// The words under the questionnaire post.
export function qnPostFooter(o: { count: number; showCount: boolean; show: "everyone" | "hidden"; locked: boolean; open: boolean }) {
  return [
    o.showCount ? `💬 ${o.count} answer${o.count === 1 ? "" : "s"} so far` : "",
    o.show === "hidden" ? "🙈 Only staff see answers" : "",
    o.locked ? "🔒 Answers can't be changed" : "",
    o.open ? "" : "⛔ Not taking answers",
  ]
    .filter(Boolean)
    .join(" · ");
}

// Who the post pings (once, when it's first posted).
export const qnPingText = (o: { pingRoleIds: string[]; pingAll: string | null }) => [o.pingAll ? `@${o.pingAll}` : "", ...o.pingRoleIds.map((id) => `<@&${id}>`)].filter(Boolean).join(" ");

// The post's text: your note, then the numbered questions.
export const qnPostBody = (intro: string, questions: QnQuestion[]) => [intro.trim(), questions.map((q, i) => `**${i + 1}.** ${q.q}`).join("\n")].filter(Boolean).join("\n\n");

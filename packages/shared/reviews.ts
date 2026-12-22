// Reviews: a "Leave a review" button for anything (a review panel), and a
// review step after an application is accepted or denied. Each review is a
// 1–5 star rating plus up to 5 questions in a Discord pop-up form, and
// becomes its own post in a forum channel.

// A Discord pop-up form holds 5 text boxes, and each box's label is 45 characters at most.
export const REVIEW_MAX_QUESTIONS = 5;
export const REVIEW_LABEL_MAX = 45;

export interface ReviewQuestion {
  label: string;
  long: boolean; // a big box instead of one line
  required: boolean;
}

export type ReviewWho = "accepted" | "denied" | "both";

// The review step on an application type (ApplicationType.review).
export interface AppReviewSetup {
  on: boolean;
  who: ReviewWho;
  dm: string; // {application} → the application's name
  questions: ReviewQuestion[];
  forumId: string | null;
  tagResult: boolean;
  tagStars: boolean;
  anon: boolean;
}

export const REVIEW_KINDS = [
  { id: "server", emoji: "🏰", name: "The server", hint: "How members like the community", questions: ["What do you like most here?", "What should we change or add?"] },
  { id: "stream", emoji: "🎥", name: "A stream", hint: "After a live stream", questions: ["Which part was best?", "What should the next stream be?"] },
  { id: "store", emoji: "🛒", name: "A store order", hint: "After someone buys from the store", questions: ["What did you buy?", "How was it?"] },
  { id: "staff", emoji: "🛡️", name: "A staff member", hint: "How a mod or helper did", questions: ["Who helped you?", "How did they do?"] },
  { id: "event", emoji: "📅", name: "An event", hint: "After a game night or raid", questions: ["Which event?", "What would make it better?"] },
  { id: "custom", emoji: "✏️", name: "Something else", hint: "Name it yourself", questions: ["Tell us about it"] },
] as const;

export const APP_REVIEW_DEFAULT: AppReviewSetup = {
  on: false,
  who: "both",
  dm: "Thanks for applying to **{application}**. How did applying go? Your review helps us make it better.",
  questions: [
    { label: "How clear were the questions?", long: false, required: true },
    { label: "Anything we should change?", long: true, required: false },
  ],
  forumId: null,
  tagResult: true,
  tagStars: true,
  anon: true,
};

const SNOWFLAKE = /^\d{15,21}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

export function cleanReviewQuestions(raw: unknown): ReviewQuestion[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((q) => (q && typeof q === "object" ? (q as Record<string, unknown>) : {}))
    .map((q) => ({ label: str(q.label, REVIEW_LABEL_MAX), long: q.long === true, required: q.required === true }))
    .filter((q) => q.label)
    .slice(0, REVIEW_MAX_QUESTIONS);
}

export function cleanAppReview(raw: unknown): AppReviewSetup {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = APP_REVIEW_DEFAULT;
  return {
    on: bool(r.on, d.on),
    who: r.who === "accepted" || r.who === "denied" ? r.who : "both",
    dm: str(r.dm, 1500) || d.dm,
    questions: r.questions === undefined ? d.questions : cleanReviewQuestions(r.questions),
    forumId: typeof r.forumId === "string" && SNOWFLAKE.test(r.forumId) ? r.forumId : null,
    tagResult: bool(r.tagResult, d.tagResult),
    tagStars: bool(r.tagStars, d.tagStars),
    anon: bool(r.anon, d.anon),
  };
}

export function reviewAsks(setup: AppReviewSetup, decision: "accepted" | "denied") {
  return setup.on && !!setup.forumId && (setup.who === "both" || setup.who === decision);
}

export const reviewStars = (n: number) => "★".repeat(Math.max(0, Math.min(5, n))) + "☆".repeat(5 - Math.max(0, Math.min(5, n)));
export const starTag = (n: number) => `${n} star${n === 1 ? "" : "s"}`;

// The forum post's title: "★★★★☆ tonyisgaming · The server" (Discord allows 100 characters).
export function reviewPostTitle(stars: number, author: string, what: string) {
  return `${reviewStars(stars)} ${author} · ${what}`.slice(0, 100);
}

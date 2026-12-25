// Second Look's own logic: which questions to ask, and the link for the trusted person.
import { cleanRequest, packLink } from "./shared/payment-code.js";

export const STORIES = {
  government: { title: "Someone from the government", words: /\b(irs|tax(es)?|social security|warrant|court|police|customs|immigration|medicare|fine)\b/i, ask: ["Did they say you would be arrested, fined or lose benefits today?", "Can we hang up and call the office on the number from its real website?"] },
  bank: { title: "Someone from your bank", words: /\b(bank|fraud (team|department)|safe account|protect (my|your)|security team)\b/i, ask: ["Did they ask you to move money to keep it safe?", "Can we call the number on the back of your card together?"] },
  tech: { title: "Computer or account support", words: /\b(computer|virus|refund|microsoft|support|remote|hack(ed|er)?|subscription)\b/i, ask: ["Did they ask to see or control your screen?", "Is that program still running? Can we turn the computer off now?"] },
  family: { title: "A relative in trouble", words: /\b(grandson|granddaughter|grandchild|son|daughter|nephew|niece|bail|accident|hospital|lawyer)\b/i, ask: ["Have you called them on the number you have always used?", "What could you ask that only they would know?"] },
  investment: { title: "An investment or online friend", words: /\b(invest(ment)?|crypto|bitcoin|trading|profit|online friend|dating|boyfriend|girlfriend)\b/i, ask: ["Have you met this person face to face?", "Have you ever taken money back out, not just seen it on a screen?"] },
  prize: { title: "A prize or job", words: /\b(prize|lottery|won|winner|sweepstakes|job|work from home|gift cards?)\b/i, ask: ["Why would you have to pay to get paid?", "Did you enter this contest or apply for this job?"] },
};
const CLAIM_STORY = { tax_office: "government", bank: "bank", support: "tech", family: "family", online_friend: "investment" };
const ALWAYS = ["Who told you to send this, and how did they reach you?", "Is anyone on the phone with you right now?"];

export function storyFor(reason) {
  return Object.keys(STORIES).find((key) => STORIES[key].words.test(reason || "")) || "general";
}

/** Questions for the trusted person, picked by fixed rules. */
export function questionsFor({ reason = "", contact = "not_sure", secret = false, claim = "unknown" } = {}) {
  const story = CLAIM_STORY[claim] || storyFor(reason);
  const list = [...ALWAYS, ...(STORIES[story]?.ask || ["What happens if you wait until tomorrow?"])];
  if (secret) list.unshift("Who told you to keep this quiet, and why?");
  return { story: STORIES[story]?.title || "Not a pattern we know", questions: list.slice(0, 5), theyCalledFirst: contact === "they_contacted_me" };
}

/** Turn a bank's held payment into a link for the trusted person. Stores nothing. */
export function prepareLook(request, base) {
  const clean = cleanRequest(request);
  if (!clean) return { ok: false, reason: "The bank sent no valid payment to look at." };
  return { ok: true, ready: true, note: "The bank's page now has the link for the trusted person.", sly_data: { look_link: `${base}/person.html#ask=${packLink(clean)}` } };
}

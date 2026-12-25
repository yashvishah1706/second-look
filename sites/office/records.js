// Alder County's made-up contact records. Only this site reads them. A bank gets yes or no.
import { signAnswer } from "./shared/signed-answer.js";
import { DEMO_SIGNING_KEY } from "./demo-signing-key.js";

const RECORDS = {
  "AC-20418": { contacted: false, note: "No letter or call this year" },
  "AC-31175": { contacted: true, note: "Letter posted 12 days ago" },
};

export function demoRecords() {
  return Object.entries(RECORDS).map(([reference, r]) => ({ reference, record: r.note, bankSees: r.contacted ? "Yes" : "No" }));
}

/** Answer a bank's question with a signed yes or no, and nothing else about the person. */
export async function checkContact(check, now = Date.now()) {
  if (!check || typeof check.person !== "string" || typeof check.challenge !== "string" || check.challenge.length > 100) return { ok: false, reason: "No taxpayer was named." };
  if (!Object.hasOwn(RECORDS, check.person)) return { ok: false, reason: "The office has no such reference." };
  const answer = { person: check.person, challenge: check.challenge, contacted: RECORDS[check.person].contacted, checkedAt: now };
  return { ok: true, weContactedThem: answer.contacted, sly_data: { contact_answer: await signAnswer(DEMO_SIGNING_KEY, answer, "contact") } };
}

export const RULES = {
  weDo: ["Write to you first, by post.", "Give you 30 days to answer.", "Let you pay at our counter or on this site."],
  weNever: ["Call to demand money today.", "Threaten you with arrest.", "Ask you to keep it secret.", "Take gift cards, crypto or a transfer to a person."],
  afterACall: ["Hang up.", "Find our number yourself, from a letter or this site, and call us.", "If you already sent money, call your bank now."],
};

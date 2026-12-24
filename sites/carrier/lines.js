// Larkline Mobile's made-up lines. Only this site reads them. A partner gets yes or no.
import { signAnswer } from "./shared/signed-answer.js";
import { DEMO_SIGNING_KEY } from "./demo-signing-key.js";

const DAY = 24 * 60 * 60 * 1000;
export const RECENT_DAYS = 7;
const LINES = {
  "LN-7Q2A": { ending: "0142", movedDaysAgo: 641 },
  "LN-4K9D": { ending: "0177", movedDaysAgo: 2 },
};

export function demoLines(now = Date.now()) {
  return Object.values(LINES).map(({ ending, movedDaysAgo }) => ({
    ending, lastMoved: new Date(now - movedDaysAgo * DAY).toISOString().slice(0, 10), daysAgo: movedDaysAgo, partnerSees: movedDaysAgo <= RECENT_DAYS ? "Yes" : "No",
  }));
}

/** Answer a bank's question with a signed yes or no, and nothing else about the line. */
export async function recentMove(check, now = Date.now()) {
  if (!check || typeof check.line !== "string" || typeof check.challenge !== "string" || check.challenge.length > 100) return { ok: false, reason: "No line was named." };
  const line = Object.hasOwn(LINES, check.line) ? LINES[check.line] : null;
  if (!line) return { ok: false, reason: "Larkline does not serve that line." };
  const answer = { line: check.line, challenge: check.challenge, moved: line.movedDaysAgo <= RECENT_DAYS, checkedAt: now };
  return { ok: true, movedInLast7Days: answer.moved, sly_data: { line_answer: await signAnswer(DEMO_SIGNING_KEY, answer) } };
}

export const HELP = {
  whatIsIt: "In a SIM swap, a thief talks a phone company into moving your number to their SIM. Your calls and text codes then go to them.",
  signs: ["Your phone suddenly shows no service in a place it usually works.", "You get a message about a SIM or eSIM you did not ask for.", "You are locked out of your email or bank."],
  doNow: ["Call your phone company from another phone and ask them to lock the number.", "Call your bank on the number printed on your card.", "Change your email password first, then the others."],
  before: ["Ask your phone company for a port-out PIN or number lock.", "Use an authenticator app instead of text codes where you can."],
};

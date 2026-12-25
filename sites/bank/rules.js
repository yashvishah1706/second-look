// The rules that hold a payment. Plain code decides, never the AI model.
import { dollars } from "./shared/payment-code.js";
import { QUESTIONS } from "./shared/story.js";

export const LARGE_CENTS = 100000;   // $1,000
export const HOLD_AT = 3;

/**
 * Weigh one payment.
 *
 * :param payment: cents, newPayee, usualCents, contact, secret, claim and flags (the
 *   follow-up questions answered yes).
 * :return: points, signals (each with text and points) and hold.
 */
export function weigh({ cents, newPayee, usualCents, contact, secret, claim = "unknown", flags = [] }) {
  const signals = [];
  if (newPayee) signals.push({ id: "new_payee", points: 1, text: "You have never paid this person before." });
  if (cents >= LARGE_CENTS) signals.push({ id: "large", points: 2, text: `It is ${dollars(LARGE_CENTS)} or more.` });
  else if (usualCents > 0 && cents >= usualCents * 5) signals.push({ id: "unusual", points: 1, text: `It is much more than your usual ${dollars(usualCents)}.` });
  if (contact === "they_contacted_me") signals.push({ id: "they_called", points: 2, text: "They contacted you first." });
  if (contact === "not_sure") signals.push({ id: "unsure", points: 1, text: "You are not sure who contacted whom." });
  if (secret) signals.push({ id: "secret", points: 3, text: "You were told to keep it quiet." });
  if (mustAskOffice({ claim, contact })) signals.push({ id: "claims_office", points: 3, text: "They say they are the tax office. We check that with the tax office." });
  for (const id of flags) signals.push({ id, points: QUESTIONS[id].points, text: QUESTIONS[id].found });
  const points = signals.reduce((sum, signal) => sum + signal.points, 0);
  return { points, signals, hold: points >= HOLD_AT };
}

/** A caller's claim to be the tax office is checked. A customer who started it is not doubted. */
export function mustAskOffice({ claim, contact }) {
  return claim === "tax_office" && contact !== "i_contacted_them";
}

/**
 * What the bank does next with a payment, from facts only.
 *
 * :param facts: hold, moved (true, false or null when not checked), decision
 *   ("approve", "stop" or null), locked, expired, askOffice (the office must answer) and
 *   contacted (its answer: true, false or null).
 * :return: status and the sentence the page shows.
 */
export function verdict({ hold, moved, decision, locked, expired, askOffice = false, contacted = null }) {
  if (decision === "stop") return { status: "stopped", text: "Your trusted person said stop. No money left your account." };
  if (moved === true) return { status: "stopped", text: "Your phone number moved to a new SIM in the last 7 days. Someone else may be getting your calls. Call us on the number on the back of your card." };
  if (askOffice && contacted === false) return { status: "stopped", text: "The tax office says it has not contacted you. Whoever called you is not them. Hang up. No money left your account." };
  if (!hold) return { status: "ready", text: "Nothing looks unusual. You can send it." };
  if (locked) return { status: "stopped", text: "Five wrong codes. This payment is closed." };
  if (expired) return { status: "stopped", text: "This payment waited a full day and has closed. Start again if you still want to send it." };
  if (moved === null) return { status: "held", text: "Held. We still need the phone company's answer." };
  if (askOffice && contacted === null) return { status: "held", text: "Held. We still need the tax office's answer." };
  if (decision !== "approve") return { status: "held", text: "Held. Now ask your trusted person for a second look." };
  return { status: "ready", text: "Your trusted person approved this exact payment. You can send it." };
}

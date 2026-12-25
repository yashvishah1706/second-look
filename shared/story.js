// Who a caller claims to be, and the follow-up questions the bank's detective may ask.
// The points are fixed here. An answer can only add caution: a "no" removes nothing.
export const CLAIMS = {
  unknown: "Not sure",
  tax_office: "Alder County Tax Office",
  bank: "My bank",
  support: "Computer or account support",
  family: "A relative, or their lawyer",
  online_friend: "Someone I met online",
  business: "A business or someone I hired",
};

export const QUESTIONS = {
  on_phone: { ask: "Are they on the phone with you right now?", found: "They are on the phone with you now. You can hang up.", points: 3 },
  coached: { ask: "Did they tell you what to say if the bank asks?", found: "They told you what to say to the bank.", points: 3 },
  remote: { ask: "Can they see or control your screen?", found: "They can see or control your screen. Turn the device off.", points: 3 },
  no_callback: { ask: "Did they tell you not to call anyone to check?", found: "They told you not to check with anyone.", points: 3 },
  threat: { ask: "Did they say something bad happens if you don't pay today?", found: "They said something bad happens if you don't pay today.", points: 2 },
  unmet: { ask: "Have you never met them in person?", found: "You have never met them in person.", points: 2 },
};

const BY_CLAIM = {
  tax_office: ["on_phone", "threat", "coached"],
  bank: ["on_phone", "remote", "coached"],
  support: ["remote", "on_phone", "coached"],
  family: ["no_callback", "on_phone", "threat"],
  online_friend: ["unmet", "coached", "threat"],
};

/** The questions that fit a claim, most telling first. */
export function questionIds(claim) {
  return BY_CLAIM[claim] || ["on_phone", "coached", "no_callback"];
}

/** Known flags only, once each, in one fixed order, so both sides spell them the same. */
export function cleanFlags(flags) {
  if (!Array.isArray(flags) || flags.some((id) => !Object.hasOwn(QUESTIONS, id))) return null;
  return Object.keys(QUESTIONS).filter((id) => flags.includes(id));
}

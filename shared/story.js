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

// Clear signs in the customer's own words of who the caller says they are.
const SIGNS = [
  ["tax_office", /\btax (office|man|fine|bill|debt|penalty|refund)\b|\bow(e|es|ed)\b[^.]{0,20}\btax(es)?\b|\bback taxes\b/i],
  ["family", /\b(grandson|granddaughter|nephew|niece|son|daughter)\b[^.]{0,60}\b(jail|bail|accident|arrested|hospital|trouble)\b/i],
];

/**
 * Who the caller says they are, when the form or the assistant left it as not sure but the
 * customer's words are clear. It can only add a check, never remove one.
 *
 * :param claim: The claim as given, or nothing.
 * :param contact: Who contacted whom.
 * :param words: What the customer said, including the reason.
 * :return: The claim to use.
 */
export function claimFrom(claim, contact, words) {
  if ((claim && claim !== "unknown") || contact === "i_contacted_them") return claim || "unknown";
  return SIGNS.find(([, sign]) => sign.test(String(words ?? "")))?.[0] || "unknown";
}

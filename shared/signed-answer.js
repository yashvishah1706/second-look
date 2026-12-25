// A partner site's yes or no, signed, so the bank's code can check it.
//
// The AI model carries the question between sites, but it never decides what the answer
// was: the answer travels beside the chat as private data (sly_data) with a signature the
// model cannot make. The challenge ties each answer to one question, so an old answer
// cannot be used again. Each kind of answer has its own label inside the signature, so one
// kind can never pass for another.
import { fromBase64Url, toBase64Url } from "./payment-code.js";

const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" };
const SIGNING = { name: "ECDSA", hash: "SHA-256" };
const KINDS = {
  line: { label: "line-answer/1", subject: "line", value: "moved", who: "The phone company" },
  contact: { label: "contact-answer/1", subject: "person", value: "contacted", who: "The tax office" },
};

function spelled(answer, kind) {
  const { label, subject, value } = KINDS[kind];
  return new TextEncoder().encode(JSON.stringify([label, answer[subject], answer.challenge, answer[value], answer.checkedAt]));
}

export async function signAnswer(privateJwk, answer, kind = "line") {
  const key = await crypto.subtle.importKey("jwk", privateJwk, ALGORITHM, false, ["sign"]);
  return { ...answer, signature: toBase64Url(await crypto.subtle.sign(SIGNING, key, spelled(answer, kind))) };
}

/** Returns "" when the answer is good, or the reason it is not. */
export async function answerProblem(publicJwk, answer, expected, now = Date.now(), kind = "line") {
  const { subject, value, who } = KINDS[kind];
  if (!answer || typeof answer !== "object" || typeof answer.signature !== "string") return `${who} sent no signed answer.`;
  if (typeof answer[value] !== "boolean" || !Number.isSafeInteger(answer.checkedAt)) return `${who}'s answer is incomplete.`;
  if (answer[subject] !== expected[subject] || answer.challenge !== expected.challenge) return `${who}'s answer is for a different question.`;
  if (Math.abs(now - answer.checkedAt) > 10 * 60 * 1000) return `${who}'s answer is too old.`;
  let good = false;
  try {
    const key = await crypto.subtle.importKey("jwk", publicJwk, ALGORITHM, false, ["verify"]);
    good = await crypto.subtle.verify(SIGNING, key, fromBase64Url(answer.signature), spelled(answer, kind));
  } catch { good = false; }
  return good ? "" : `${who}'s signature does not match its answer.`;
}

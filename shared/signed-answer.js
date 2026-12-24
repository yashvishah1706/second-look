// The phone company's yes or no, signed, so the bank's code can check it.
//
// The AI model carries the question between sites, but it never decides what the answer
// was: the answer travels beside the chat as private data (sly_data) with a signature the
// model cannot make. The challenge ties each answer to one question, so an old "no"
// cannot be used again.
import { fromBase64Url, toBase64Url } from "./payment-code.js";

const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" };
const SIGNING = { name: "ECDSA", hash: "SHA-256" };

function spelled(answer) {
  return new TextEncoder().encode(JSON.stringify(["line-answer/1", answer.line, answer.challenge, answer.moved, answer.checkedAt]));
}

export async function signAnswer(privateJwk, answer) {
  const key = await crypto.subtle.importKey("jwk", privateJwk, ALGORITHM, false, ["sign"]);
  return { ...answer, signature: toBase64Url(await crypto.subtle.sign(SIGNING, key, spelled(answer))) };
}

/** Returns "" when the answer is good, or the reason it is not. */
export async function answerProblem(publicJwk, answer, expected, now = Date.now()) {
  if (!answer || typeof answer !== "object" || typeof answer.signature !== "string") return "The phone company sent no signed answer.";
  if (typeof answer.moved !== "boolean" || !Number.isSafeInteger(answer.checkedAt)) return "The phone company's answer is incomplete.";
  if (answer.line !== expected.line || answer.challenge !== expected.challenge) return "The phone company's answer is for a different question.";
  if (Math.abs(now - answer.checkedAt) > 10 * 60 * 1000) return "The phone company's answer is too old.";
  let good = false;
  try {
    const key = await crypto.subtle.importKey("jwk", publicJwk, ALGORITHM, false, ["verify"]);
    good = await crypto.subtle.verify(SIGNING, key, fromBase64Url(answer.signature), spelled(answer));
  } catch { good = false; }
  return good ? "" : "The phone company's signature does not match its answer.";
}

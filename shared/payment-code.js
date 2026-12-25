// The approval code: how a trusted person's yes or no travels by voice, with no server.
//
// At pairing, the bank and the trusted person's phone share a random secret. Later the
// phone turns "approve" or "stop", plus the exact payment, into an 8-digit code. The bank
// works out the same code from the payment it is holding. If the amount, the account or the
// name differ by one character, the codes differ, so a yes for one payment never releases
// another.
import { CLAIMS, cleanFlags } from "./story.js";

const encoder = new TextEncoder();

export const DECISIONS = ["approve", "stop"];

/** Base64url for links, without padding. */
export function toBase64Url(bytes) {
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text) {
  const binary = atob(String(text).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function packLink(value) {
  return toBase64Url(encoder.encode(JSON.stringify(value)));
}

export function unpackLink(text) {
  return JSON.parse(new TextDecoder().decode(fromBase64Url(text)));
}

export function newSecret() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * Check a payment request and keep only its known fields. Returns null for anything else,
 * so a page never shows or signs a malformed request.
 */
export function cleanRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const text = (item, max) => typeof item === "string" && item.trim().length > 0 && item.length <= max;
  if (value.v !== 2 || !text(value.id, 40) || !text(value.payee, 80) || !text(value.from, 60) || !text(value.bank, 60)) return null;
  if (!/^\d{4}$/.test(value.account || "")) return null;
  if (!Number.isSafeInteger(value.cents) || value.cents < 1) return null;
  if (typeof value.reason !== "string" || value.reason.length > 200) return null;
  if (!["they_contacted_me", "i_contacted_them", "not_sure"].includes(value.contact)) return null;
  if (typeof value.secret !== "boolean" || !Number.isSafeInteger(value.expires)) return null;
  const flags = cleanFlags(value.flags);
  if (!flags || !Object.hasOwn(CLAIMS, value.claim)) return null;
  const { v, id, payee, account, cents, reason, contact, secret, claim, from, bank, expires } = value;
  return { v, id, payee, account, cents, reason, contact, secret, claim, flags, from, bank, expires };
}

/** One fixed spelling of the payment, so both sides hash the same bytes. */
export function canonicalRequest(request) {
  const clean = cleanRequest(request);
  if (!clean) throw new Error("Not a valid payment request.");
  return JSON.stringify(["second-look/2", clean.id, clean.cents, clean.payee, clean.account, clean.reason, clean.contact, clean.secret, clean.claim, clean.flags, clean.from, clean.bank, clean.expires]);
}

/** The 8-digit code for one decision about one exact payment. */
export async function decisionCode(secret, request, decision) {
  if (!DECISIONS.includes(decision)) throw new Error("Unknown decision.");
  const key = await crypto.subtle.importKey("raw", fromBase64Url(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${decision}|${canonicalRequest(request)}`)));
  // Six bytes give 2^48 values, so the remainder's bias toward low codes is negligible.
  let number = 0;
  for (const byte of mac.subarray(0, 6)) number = number * 256 + byte;
  return String(number % 100000000).padStart(8, "0");
}

/** Which decision a typed code stands for, or null when it fits neither. */
export async function readCode(secret, request, typed) {
  const digits = String(typed).replace(/\D/g, "");
  if (digits.length !== 8) return null;
  for (const decision of DECISIONS) {
    if (await decisionCode(secret, request, decision) === digits) return decision;
  }
  return null;
}

export function spokenCode(code) {
  return `${code.slice(0, 4)} ${code.slice(4)}`;
}

export function dollars(cents) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

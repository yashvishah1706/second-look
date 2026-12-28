// Fernhill Savings' payment desk. It holds the state and applies rules.js. It touches no
// page elements, so the page, the assistant and the tests all use the same code.
import { answerProblem } from "./shared/signed-answer.js";
import { cleanRequest, dollars, newSecret, packLink, readCode } from "./shared/payment-code.js";
import { CARRIER_KEY } from "./carrier-key.js";
import { OFFICE_KEY } from "./office-key.js";
import { CLAIMS, claimFrom, cleanFlags, questionIds, QUESTIONS } from "./shared/story.js";
import { mustAskOffice, verdict, weigh } from "./rules.js";

const DAY = 24 * 60 * 60 * 1000;
export const BANK_NAME = "Fernhill Savings";

export const CUSTOMERS = {
  ruth: {
    id: "ruth", name: "Ruth Ellery", first: "Ruth", balanceCents: 1284050, usualCents: 6500, line: "LN-7Q2A", taxRef: "AC-20418", phone: "ending 0142",
    trusted: { name: "Maya Ellery", first: "Maya", relation: "daughter" },
    payees: [{ name: "Green Row Gardening", account: "3306", lastCents: 6000 }, { name: "Hollis Dental", account: "9120", lastCents: 8500 }],
  },
  sam: {
    id: "sam", name: "Sam Okafor", first: "Sam", balanceCents: 902000, usualCents: 12000, line: "LN-4K9D", taxRef: "AC-31175", phone: "ending 0177",
    trusted: { name: "Ben Okafor", first: "Ben", relation: "brother" },
    payees: [{ name: "Tollgate Garage", account: "5518", lastCents: 14000 }],
  },
};

const refuse = (reason, field) => ({ ok: false, reason, ...(field ? { field } : {}) });

export class BankDesk {
  /** storage keeps the pairing secret, as the bank's own server would. */
  constructor({ storage, now = () => Date.now(), secondLook = "" }) {
    this.storage = storage;
    this.now = now;
    this.secondLook = secondLook;
    this.listeners = new Set();
    this.balances = Object.fromEntries(Object.values(CUSTOMERS).map((c) => [c.id, c.balanceCents]));
    this.sent = [];
    this.customer = CUSTOMERS.ruth;
    this.payment = null;
  }

  onChange(listener) { this.listeners.add(listener); }
  changed() { for (const listener of this.listeners) listener(); }

  switchCustomer(id) {
    if (!CUSTOMERS[id]) return refuse("No such demo customer.");
    this.customer = CUSTOMERS[id];
    this.payment = null;
    this.changed();
    return { ok: true, customer: this.customer.name };
  }

  pairingSecret() {
    const name = `fernhill-pairing-${this.customer.id}`;
    let secret = null;
    try { secret = this.storage.getItem(name); } catch { /* storage off: use memory */ }
    secret ||= this.memory?.[name];
    if (!secret) {
      secret = newSecret();
      (this.memory ||= {})[name] = secret;
      try { this.storage.setItem(name, secret); } catch { /* kept in memory */ }
    }
    return secret;
  }

  /** The link that pairs the trusted person's phone. Used once, before any trouble. */
  pairingLink() {
    const { name, first, trusted } = this.customer;
    const value = { v: 1, secret: this.pairingSecret(), from: name, first, person: trusted.first, bank: BANK_NAME };
    return `${this.secondLook}/person.html#pair=${packLink(value)}`;
  }

  /** One link that pairs and asks, for trying both sides in one browser. */
  demoLink() {
    return this.payment?.lookLink ? `${this.pairingLink()}&${new URL(this.payment.lookLink).hash.slice(1)}` : "";
  }

  startPayment({ payeeName, account, amountDollars, reason = "", contact, toldSecret, claimsToBe: given = "unknown", said = "" }) {
    const claimsToBe = claimFrom(given, contact, `${reason}. ${said}`);
    if (this.payment && this.view().status === "held") return refuse("Another payment is already on hold. Cancel it first.");
    const payee = String(payeeName ?? "").trim().replace(/\s+/g, " ");
    if (!payee || payee.length > 80) return refuse("Enter who you are paying.", "payeeName");
    const known = this.customer.payees.find((p) => p.name.toLowerCase() === payee.toLowerCase());
    const digits = String(account ?? "").trim() || known?.account || "";
    if (!/^\d{4}$/.test(digits)) return refuse("Enter the last 4 digits of their account.", "account");
    const cents = Math.round(Number(amountDollars) * 100);
    if (!Number.isSafeInteger(cents) || cents < 1 || Math.abs(cents - Number(amountDollars) * 100) > 1e-6) return refuse("Enter an amount in dollars and cents.", "amountDollars");
    if (cents > this.balances[this.customer.id]) return refuse(`That is more than your balance of ${dollars(this.balances[this.customer.id])}.`, "amountDollars");
    if (!["they_contacted_me", "i_contacted_them", "not_sure"].includes(contact)) return refuse("Say who contacted whom.", "contact");
    if (typeof toldSecret !== "boolean") return refuse("Say whether anyone told you to keep this quiet.", "toldSecret");
    if (!Object.hasOwn(CLAIMS, claimsToBe)) return refuse("Say who they claim to be.", "claimsToBe");
    const why = String(reason).trim();
    if (why.length > 200) return refuse("Keep the reason under 200 characters.", "reason");
    // A saved name with a different account is a classic trick, so it counts as new.
    const newPayee = !known || known.account !== digits;
    const id = `P-${newSecret().slice(0, 8).replace(/[-_]/g, "x")}`;
    this.payment = {
      request: { v: 2, id, payee: known && !newPayee ? known.name : payee, account: digits, cents, reason: why, contact, secret: toldSecret, claim: claimsToBe, flags: [], from: this.customer.name, bank: BANK_NAME, expires: this.now() + DAY },
      newPayee, answers: {}, challenge: newSecret(), officeChallenge: newSecret(), moved: null, contacted: null, lookLink: "", decision: null, wrongCodes: 0, notes: {}, done: null,
    };
    this.reweigh();
    this.changed();
    return this.receipt();
  }

  reweigh() {
    const { request: r, newPayee } = this.payment;
    this.payment.risk = weigh({ cents: r.cents, newPayee, usualCents: this.customer.usualCents, contact: r.contact, secret: r.secret, claim: r.claim, flags: r.flags });
  }

  /** New facts make a new request, so an earlier link, code or approval no longer fits. */
  learn(change) {
    const payment = this.payment;
    payment.request = { ...payment.request, ...change };
    payment.lookLink = "";
    payment.decision = null;
    this.reweigh();
  }

  isOpen() {
    return !!this.payment && ["held", "ready"].includes(this.view().status);
  }

  /** Record a follow-up answer. A yes stays a yes, so no one can be talked out of one. */
  noteAnswer(question, answer) {
    if (!this.isOpen()) return refuse("There is no open payment to ask about.");
    if (!Object.hasOwn(QUESTIONS, question)) return refuse("That is not one of the bank's questions.");
    if (!["yes", "no", "not_sure"].includes(answer)) return refuse("The answer is yes, no or not_sure.");
    if (this.payment.answers[question] !== "yes") {
      this.payment.answers[question] = answer;
      if (answer === "yes") this.learn({ flags: cleanFlags([...this.payment.request.flags, question]) });
      this.changed();
    }
    return this.receipt();
  }

  /** Record who they claim to be. Once known it stays, so the check cannot be dodged. */
  noteClaim(claim) {
    if (!this.isOpen()) return refuse("There is no open payment to ask about.");
    if (!Object.hasOwn(CLAIMS, claim)) return refuse("That is not one of the bank's choices.");
    const now = this.payment.request.claim;
    if (claim !== now && now !== "unknown") return refuse(`The customer already said: ${CLAIMS[now]}. To change it, cancel and start again.`);
    if (claim !== now) { this.learn({ claim }); this.changed(); }
    return this.receipt();
  }

  /** Up to three questions that fit the claim and have no answer yet. */
  openQuestions() {
    if (!this.isOpen()) return [];
    return questionIds(this.payment.request.claim).filter((id) => !this.payment.answers[id]).map((id) => ({ id, ask: QUESTIONS[id].ask }));
  }

  asksOffice() {
    return !!this.payment && mustAskOffice(this.payment.request);
  }

  /** Partner checks still worth making. Nothing is worth asking once a payment is stopped. */
  openChecks() {
    if (this.view().status !== "held") return [];
    const { moved, contacted, lookLink, decision } = this.payment;
    return [...(moved === null ? ["phone_check"] : []), ...(this.asksOffice() && contacted === null ? ["tax_office_check"] : []), ...(lookLink || decision ? [] : ["second_look_desk"])];
  }

  /** The private packets for the partner sites. Each partner gets only its own. */
  packets() {
    if (!this.payment || this.payment.done || !this.payment.risk.hold) return {};
    return {
      payment_request: { ...this.payment.request }, line_check: { line: this.customer.line, challenge: this.payment.challenge },
      ...(this.asksOffice() ? { contact_check: { person: this.customer.taxRef, challenge: this.payment.officeChallenge } } : {}),
    };
  }

  /** Take what the partner sites sent back, and check it before believing it. */
  async recordAnswers({ line_answer: line, look_link: link, contact_answer: contact } = {}) {
    const payment = this.payment;
    if (!payment || payment.done) return refuse("No payment is on hold.");
    if (line) {
      const problem = await answerProblem(CARRIER_KEY, line, { line: this.customer.line, challenge: payment.challenge }, this.now());
      payment.notes.line = problem;
      // A bad answer never changes a good one already recorded.
      if (!problem) payment.moved = line.moved;
    }
    if (contact) {
      const problem = await answerProblem(OFFICE_KEY, contact, { person: this.customer.taxRef, challenge: payment.officeChallenge }, this.now(), "contact");
      payment.notes.office = problem;
      if (!problem) payment.contacted = contact.contacted;
    }
    if (link) {
      const prefix = `${this.secondLook}/person.html#ask=`;
      const good = typeof link === "string" && link === prefix + packLink(cleanRequest(payment.request));
      payment.notes.look = good ? "" : "Second Look sent a link for a different payment.";
      if (good) payment.lookLink = link;
    }
    if (payment !== this.payment) return refuse("The payment changed while it was being checked.");
    this.changed();
    return this.receipt();
  }

  async enterCode(code) {
    const payment = this.payment;
    const view = this.view();
    if (!payment || view.status !== "held") return refuse("No payment is waiting for a code.");
    const digits = String(code ?? "").replace(/\D/g, "");
    if (digits.length !== 8) return refuse("The code has 8 digits.", "code");
    const decision = await readCode(this.pairingSecret(), payment.request, digits);
    if (payment !== this.payment) return refuse("The payment changed while the code was being checked.");
    if (!decision) {
      payment.wrongCodes += 1;
      this.changed();
      const left = 5 - payment.wrongCodes;
      return refuse(left > 0 ? `That code is not for this exact payment. ${left} ${left === 1 ? "try" : "tries"} left.` : "Five wrong codes. This payment is closed.", "code");
    }
    payment.decision = decision;
    this.changed();
    return this.receipt();
  }

  /** Read-only: would sendPayment go through right now? */
  checkSend(paymentId) {
    const view = this.view();
    if (!this.payment) return refuse("There is no payment to send.");
    if (paymentId !== this.payment.request.id) return refuse("That is not the payment on this page.");
    if (view.status !== "ready") return refuse(view.text);
    return { ok: true, payment: { ...this.payment.request } };
  }

  sendPayment(paymentId) {
    const check = this.checkSend(paymentId);
    if (!check.ok) return check;
    const { cents, payee, account, id } = this.payment.request;
    this.balances[this.customer.id] -= cents;
    this.payment.done = "sent";
    this.sent.unshift({ id, payee, amount: dollars(cents), customer: this.customer.name });
    this.changed();
    return { ok: true, status: "sent", paymentId: id, to: `${payee}, account ending ${account}`, amount: dollars(cents), balance: dollars(this.balances[this.customer.id]) };
  }

  cancelPayment() {
    if (!this.payment || this.payment.done) return refuse("There is no payment to cancel.");
    this.payment.done = "cancelled";
    this.changed();
    return { ok: true, status: "cancelled", note: "No money left the account." };
  }

  view() {
    const p = this.payment;
    if (!p) return { status: "empty", text: "No payment yet." };
    if (p.done === "sent") return { status: "sent", text: `Sent ${dollars(p.request.cents)} to ${p.request.payee}.` };
    if (p.done === "cancelled") return { status: "cancelled", text: "Cancelled. No money left your account." };
    return verdict({ hold: p.risk.hold, moved: p.moved, decision: p.decision, locked: p.wrongCodes >= 5, expired: this.now() > p.request.expires, askOffice: this.asksOffice(), contacted: p.contacted });
  }

  /** What the assistant may read about the payment. The link and secret stay out. */
  receipt() {
    const p = this.payment;
    const view = this.view();
    if (!p) return { ok: true, status: view.status, message: view.text };
    const { trusted } = this.customer;
    let next = "Nothing more to do.";
    if (view.status === "ready") next = "Tell the customer it is ready, and send it only if they ask.";
    if (view.status === "held") {
      next = this.openChecks().length ? "Have the detective look into it."
        : `Tell the customer to show ${trusted.first} the link or QR code on this page, then type the 8-digit code ${trusted.first} reads out.`;
    }
    return {
      ok: true, status: view.status, message: view.text, paymentId: p.request.id, payee: p.request.payee, accountEnding: p.request.account,
      amount: dollars(p.request.cents), whyHeld: p.risk.hold ? p.risk.signals.map((s) => s.text) : [],
      phoneCheck: p.moved === null ? (p.notes.line || "not checked yet") : p.moved ? "number moved to a new SIM in the last 7 days" : "number not moved recently",
      theyClaimToBe: CLAIMS[p.request.claim],
      ...(this.asksOffice() ? { taxOfficeCheck: p.contacted === null ? (p.notes.office || "not checked yet") : p.contacted ? "the tax office did contact the customer" : "the tax office did NOT contact the customer" } : {}),
      secondLook: p.decision ? `${trusted.first} said ${p.decision}` : p.lookLink ? `waiting for ${trusted.first}` : (p.notes.look || "not asked yet"), next,
    };
  }

  /**
   * The facts for the chat, written by the bank and not by a model.
   *
   * :return: key, which changes whenever a fact does, the text, and final: true when the
   *   payment is stopped and there is nothing left to ask.
   */
  record() {
    const p = this.payment;
    const { status, text } = this.view();
    if (!p || !["held", "stopped"].includes(status)) return { key: `${p?.request.id || ""} ${status}`, text: "", final: false };
    const { trusted } = this.customer;
    const lines = [`**${status === "held" ? "On hold" : "Stopped"}: ${dollars(p.request.cents)} to ${p.request.payee}.** ${text}`, "", "What was checked:"];
    if (this.asksOffice()) lines.push(`- Tax office: ${p.contacted === null ? "no answer yet" : p.contacted ? "it did contact you" : "it did not contact you"}.`);
    lines.push(`- Phone company: ${p.moved === null ? "not asked, or no answer" : p.moved ? "your number moved to a new SIM in the last 7 days" : "your number has not moved to a new SIM in the last 7 days"}.`);
    if (p.decision || p.lookLink) lines.push(`- ${trusted.first}: ${p.decision === "stop" ? "said stop" : p.decision ? "approved it" : "has not answered yet"}.`);
    const undone = status === "held" && this.openChecks().length > 0;
    if (undone) lines.push("", "Some checks are still open. Press **Run the checks** higher on this page to finish them.");
    return { key: JSON.stringify([p.request, status, p.moved, p.contacted, p.lookLink, p.decision]), text: lines.join("\n"), final: status === "stopped" };
  }

  /** What the detective works from: the facts, what is still open and what it may ask. */
  caseFile() {
    if (!this.payment) return refuse("There is no payment to look into.");
    return { ...this.receipt(), next: undefined, answers: { ...this.payment.answers }, openChecks: this.openChecks(), openQuestions: this.openQuestions() };
  }

  state() {
    const c = this.customer;
    return {
      demo: "Made-up bank, people and money.", customer: c.name, balance: dollars(this.balances[c.id]), phone: `number ${c.phone}`,
      trustedPerson: `${c.trusted.name} (${c.trusted.relation})`, usualPayment: dollars(c.usualCents),
      savedPayees: c.payees.map((p) => ({ name: p.name, accountEnding: p.account, lastPaid: dollars(p.lastCents) })),
      payment: this.payment ? this.receipt() : null,
      rules: { heldAt: "3 points", points: "new payee 1; $1,000 or more 2, or 5 times your usual 1; they contacted you 2, not sure 1; told to keep it quiet 3; a caller who says they are the tax office 3; each worrying follow-up answer 2 or 3", simMoved: "always stops a held payment" },
    };
  }
}

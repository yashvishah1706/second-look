// Fernhill Savings' payment desk. It holds the state and applies rules.js. It touches no
// page elements, so the page, the assistant and the tests all use the same code.
import { answerProblem } from "./shared/signed-answer.js";
import { cleanRequest, dollars, newSecret, packLink, readCode } from "./shared/payment-code.js";
import { CARRIER_KEY } from "./carrier-key.js";
import { verdict, weigh } from "./rules.js";

const DAY = 24 * 60 * 60 * 1000;
export const BANK_NAME = "Fernhill Savings";

export const CUSTOMERS = {
  ruth: {
    id: "ruth", name: "Ruth Ellery", first: "Ruth", balanceCents: 1284050, usualCents: 6500, line: "LN-7Q2A", phone: "ending 0142",
    trusted: { name: "Maya Ellery", first: "Maya", relation: "daughter" },
    payees: [{ name: "Green Row Gardening", account: "3306", lastCents: 6000 }, { name: "Hollis Dental", account: "9120", lastCents: 8500 }],
  },
  sam: {
    id: "sam", name: "Sam Okafor", first: "Sam", balanceCents: 902000, usualCents: 12000, line: "LN-4K9D", phone: "ending 0177",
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

  startPayment({ payeeName, account, amountDollars, reason = "", contact, toldSecret }) {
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
    const why = String(reason).trim();
    if (why.length > 200) return refuse("Keep the reason under 200 characters.", "reason");
    // A saved name with a different account is a classic trick, so it counts as new.
    const newPayee = !known || known.account !== digits;
    const risk = weigh({ cents, newPayee, usualCents: this.customer.usualCents, contact, secret: toldSecret });
    const id = `P-${newSecret().slice(0, 8).replace(/[-_]/g, "x")}`;
    this.payment = {
      request: { v: 1, id, payee: known && !newPayee ? known.name : payee, account: digits, cents, reason: why, contact, secret: toldSecret, from: this.customer.name, bank: BANK_NAME, expires: this.now() + DAY },
      risk, challenge: newSecret(), moved: null, lookLink: "", decision: null, wrongCodes: 0, notes: {}, done: null,
    };
    this.changed();
    return this.receipt();
  }

  /** The two private packets for the partner sites. Each partner gets only its own. */
  packets() {
    if (!this.payment || this.payment.done || !this.payment.risk.hold) return {};
    return { payment_request: { ...this.payment.request }, line_check: { line: this.customer.line, challenge: this.payment.challenge } };
  }

  /** Take what the partner sites sent back, and check it before believing it. */
  async recordAnswers({ line_answer: line, look_link: link } = {}) {
    const payment = this.payment;
    if (!payment || payment.done) return refuse("No payment is on hold.");
    if (line) {
      const problem = await answerProblem(CARRIER_KEY, line, { line: this.customer.line, challenge: payment.challenge }, this.now());
      payment.notes.line = problem;
      // A bad answer never changes a good one already recorded.
      if (!problem) payment.moved = line.moved;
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
    return verdict({ hold: p.risk.hold, moved: p.moved, decision: p.decision, locked: p.wrongCodes >= 5, expired: this.now() > p.request.expires });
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
      const missing = [];
      if (p.moved === null) missing.push("phone_check");
      if (!p.lookLink) missing.push("second_look_desk");
      next = missing.length ? `Ask ${missing.join(" and ")}, then call website_record_answers.`
        : `Tell the customer to show ${trusted.first} the link or QR code on this page, then type the 8-digit code ${trusted.first} reads out.`;
    }
    return {
      ok: true, status: view.status, message: view.text, paymentId: p.request.id, payee: p.request.payee, accountEnding: p.request.account,
      amount: dollars(p.request.cents), whyHeld: p.risk.hold ? p.risk.signals.map((s) => s.text) : [],
      phoneCheck: p.moved === null ? (p.notes.line || "not checked yet") : p.moved ? "number moved to a new SIM in the last 7 days" : "number not moved recently",
      secondLook: p.decision ? `${trusted.first} said ${p.decision}` : p.lookLink ? `waiting for ${trusted.first}` : (p.notes.look || "not asked yet"), next,
    };
  }

  state() {
    const c = this.customer;
    return {
      demo: "Made-up bank, people and money.", customer: c.name, balance: dollars(this.balances[c.id]), phone: `number ${c.phone}`,
      trustedPerson: `${c.trusted.name} (${c.trusted.relation})`, usualPayment: dollars(c.usualCents),
      savedPayees: c.payees.map((p) => ({ name: p.name, accountEnding: p.account, lastPaid: dollars(p.lastCents) })),
      payment: this.payment ? this.receipt() : null,
      rules: { heldAt: "3 points", points: "new payee 1; $1,000 or more 2, or 5 times your usual 1; they contacted you 2, not sure 1; told to keep it quiet 3", simMoved: "always stops a held payment" },
    };
  }
}

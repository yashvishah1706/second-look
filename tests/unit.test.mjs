import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const D = "../dist/local";
const { BankDesk } = await import(`${D}/bank/desk.js`);
const { weigh, verdict } = await import(`${D}/bank/rules.js`);
const code = await import(`${D}/bank/shared/payment-code.js`);
const signed = await import(`${D}/bank/shared/signed-answer.js`);
const { CARRIER_KEY } = await import(`${D}/bank/carrier-key.js`);
const { checkContact } = await import(`${D}/office/records.js`);
const { recentMove } = await import(`${D}/carrier/lines.js`);
const { prepareLook, questionsFor } = await import(`${D}/second-look/look.js`);
const LOOK = "http://localhost:8083";

const TAX = { payeeName: "Daniel Reyes", account: "7741", amountDollars: "4800", reason: "a fine", contact: "they_contacted_me", toldSecret: true };
function makeDesk(now = { t: Date.now() }) {
  const store = new Map();
  const desk = new BankDesk({ storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, now: () => now.t, secondLook: LOOK });
  return { desk, now };
}
async function checked(desk, now) {
  const p = desk.packets();
  const line = await recentMove(p.line_check, now.t);
  const look = prepareLook(p.payment_request, LOOK);
  return desk.recordAnswers({ ...line.sly_data, ...look.sly_data });
}
const read = (desk, decision, change = {}) => code.decisionCode(desk.pairingSecret(), { ...desk.payment.request, ...change }, decision);

test("rules: ordinary payment goes, pressured payment is held, on both sides of the limit", () => {
  assert.equal(weigh({ cents: 6000, newPayee: false, usualCents: 6500, contact: "i_contacted_them", secret: false }).points, 0);
  assert.equal(weigh({ cents: 99999, newPayee: true, usualCents: 50000, contact: "i_contacted_them", secret: false }).hold, false);
  assert.equal(weigh({ cents: 100000, newPayee: true, usualCents: 50000, contact: "i_contacted_them", secret: false }).hold, true);
  assert.equal(weigh({ cents: 500, newPayee: false, usualCents: 6500, contact: "i_contacted_them", secret: true }).hold, true);
});

test("rules: no mix of facts releases a held payment without a phone answer and an approval", () => {
  for (const moved of [true, false, null]) for (const decision of ["approve", "stop", null]) for (const locked of [true, false]) for (const expired of [true, false]) {
    const { status } = verdict({ hold: true, moved, decision, locked, expired });
    assert.equal(status === "ready", moved === false && decision === "approve" && !locked && !expired, JSON.stringify({ moved, decision, locked, expired }));
  }
});

test("full story: held, checked, approved, sent once", async () => {
  const { desk, now } = makeDesk();
  assert.equal(desk.startPayment(TAX).status, "held");
  const id = desk.payment.request.id;
  assert.equal(desk.sendPayment(id).ok, false);
  await checked(desk, now);
  assert.equal(desk.view().status, "held");
  assert.equal((await desk.enterCode(code.spokenCode(await read(desk, "approve")))).status, "ready");
  assert.equal(desk.sendPayment(id).amount, "$4,800.00");
  assert.equal(desk.balances.ruth, 1284050 - 480000);
  assert.equal(desk.sendPayment(id).ok, false);
  assert.equal(desk.balances.ruth, 1284050 - 480000);
});

test("stop closes the payment for good", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(TAX); await checked(desk, now);
  assert.equal((await desk.enterCode(await read(desk, "stop"))).status, "stopped");
  assert.equal((await desk.enterCode(await read(desk, "approve"))).ok, false);
  assert.equal(desk.sendPayment(desk.payment.request.id).ok, false);
});

test("a code for a changed amount, account, name, reason or answer does not work", async () => {
  for (const change of [{ cents: 480001 }, { cents: 2000 }, { account: "7742" }, { payee: "Daniel Reyez" }, { reason: "gift" }, { secret: false }, { contact: "not_sure" }, { id: "P-other" }, { claim: "bank" }, { flags: ["on_phone"] }]) {
    const { desk, now } = makeDesk();
    desk.startPayment(TAX); await checked(desk, now);
    assert.equal((await desk.enterCode(await read(desk, "approve", change))).ok, false, JSON.stringify(change));
    assert.equal(desk.view().status, "held");
  }
});

test("another phone's secret does not work, and five wrong codes close the payment", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(TAX); await checked(desk, now);
  const good = await read(desk, "approve");
  const other = await code.decisionCode(code.newSecret(), desk.payment.request, "approve");
  for (let i = 0; i < 5; i++) assert.equal((await desk.enterCode(other)).ok, false);
  assert.equal(desk.view().status, "stopped");
  assert.equal((await desk.enterCode(good)).ok, false);
});

test("a number that just moved stops the payment, even with an approval", async () => {
  const { desk, now } = makeDesk();
  desk.switchCustomer("sam");
  desk.startPayment({ ...TAX, amountDollars: 3200 });
  assert.equal((await checked(desk, now)).status, "stopped");
  desk.payment.decision = "approve";
  assert.equal(desk.view().status, "stopped");
});

test("a missing phone answer keeps the payment held after an approval", async () => {
  const { desk } = makeDesk();
  desk.startPayment(TAX);
  await desk.recordAnswers(prepareLook(desk.packets().payment_request, LOOK).sly_data);
  await desk.enterCode(await read(desk, "approve"));
  assert.equal(desk.view().status, "held");
});

test("forged, altered, replayed and stale phone answers are refused", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(TAX);
  const real = (await recentMove(desk.packets().line_check, now.t)).sly_data.line_answer;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const forged = await signed.signAnswer(await crypto.subtle.exportKey("jwk", pair.privateKey), { line: real.line, challenge: real.challenge, moved: false, checkedAt: now.t });
  for (const bad of [forged, { ...real, moved: true }, { ...real, signature: "" }, { ...real, challenge: "old" }, { ...real, line: "LN-4K9D" }, "no", { moved: false }]) {
    await desk.recordAnswers({ line_answer: bad });
    assert.equal(desk.payment.moved, null);
  }
  now.t += 11 * 60 * 1000;
  await desk.recordAnswers({ line_answer: real });
  assert.equal(desk.payment.moved, null);
  now.t -= 11 * 60 * 1000;
  desk.cancelPayment(); desk.startPayment(TAX);
  await desk.recordAnswers({ line_answer: real });
  assert.equal(desk.payment.moved, null, "an answer to an earlier payment is refused");
  assert.equal(await signed.answerProblem(CARRIER_KEY, real, real, now.t), "");
});

test("a link for another payment or another site is refused", async () => {
  const { desk } = makeDesk();
  desk.startPayment(TAX);
  const request = desk.packets().payment_request;
  for (const link of [prepareLook({ ...request, cents: 2000 }, LOOK).sly_data.look_link, prepareLook(request, "https://evil.example").sly_data.look_link, "javascript:alert(1)", 5]) {
    await desk.recordAnswers({ look_link: link });
    assert.equal(desk.payment.lookLink, "");
  }
});

test("each partner gets only its own packet, and results the model reads hold no private value", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(TAX);
  const { line_check: line, payment_request: request } = desk.packets();
  assert.deepEqual(Object.keys(line).sort(), ["challenge", "line"]);
  assert.ok(!JSON.stringify(request).includes("LN-"));
  await checked(desk, now);
  const seen = JSON.stringify([desk.receipt(), desk.state()]);
  for (const secret of [desk.pairingSecret(), line.line, line.challenge, "#ask=", "#pair="]) assert.ok(!seen.includes(secret), secret);
  const net = JSON.parse(await readFile(new URL(`${D}/bank/fernhill_savings.network.json`, import.meta.url), "utf8"));
  const allow = Object.fromEntries(net.tools.map((t) => [t.name, t.allow?.to_downstream?.sly_data]));
  assert.deepEqual(allow.phone_check, ["line_check"]);
  assert.deepEqual(allow.second_look_desk, ["payment_request"]);
  assert.equal(allow.fernhill_assistant, undefined);
});

test("bad input changes nothing; a saved name with another account counts as new", () => {
  const { desk } = makeDesk();
  for (const bad of [{ payeeName: "" }, { account: "12" }, { amountDollars: "abc" }, { amountDollars: 0 }, { amountDollars: -5 }, { amountDollars: 1.005 }, { amountDollars: 99999 }, { contact: "x" }, { toldSecret: undefined }, { reason: "x".repeat(201) }]) {
    assert.equal(desk.startPayment({ ...TAX, ...bad }).ok, false, JSON.stringify(bad));
    assert.equal(desk.payment, null);
  }
  desk.startPayment({ ...TAX, payeeName: "green row gardening", account: "9999", amountDollars: 19.99, toldSecret: false, contact: "i_contacted_them" });
  assert.deepEqual(desk.payment.risk.signals.map((s) => s.id), ["new_payee"]);
  assert.equal(desk.payment.request.cents, 1999);
});

test("a held payment expires after a day", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(TAX); await checked(desk, now);
  const good = await read(desk, "approve");
  now.t += 24 * 60 * 60 * 1000 + 1;
  assert.equal((await desk.enterCode(good)).ok, false);
  assert.equal(desk.view().status, "stopped");
});

test("questions match the story, and links with bad payments are refused", () => {
  assert.equal(questionsFor({ reason: "He said I owe the IRS a fine" }).story, "Someone from the government");
  assert.equal(questionsFor({ reason: "Computer virus" }).story, "Computer or account support");
  assert.equal(questionsFor({ reason: "new sofa" }).story, "Not a pattern we know");
  assert.match(questionsFor({ reason: "x", secret: true }).questions[0], /keep this quiet/);
  for (const bad of [null, {}, [], { v: 2 }]) assert.equal(prepareLook(bad, LOOK).ok, false);
});

const OFFICE = { ...TAX, claimsToBe: "tax_office" };

test("the tax office's no stops the payment, even with an approval", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(OFFICE);
  assert.deepEqual(desk.openChecks(), ["phone_check", "tax_office_check", "second_look_desk"]);
  await desk.recordAnswers((await checkContact(desk.packets().contact_check, now.t)).sly_data);
  assert.equal(desk.view().status, "stopped");
  assert.deepEqual(desk.openChecks(), [], "nothing more is worth asking");
  desk.payment.moved = false; desk.payment.decision = "approve";
  assert.equal(desk.sendPayment(desk.payment.request.id).ok, false);
});

test("the tax office's yes does not release anything, and a missing answer keeps the hold", async () => {
  const { desk, now } = makeDesk();
  desk.customer = { ...desk.customer, taxRef: "AC-31175" };
  desk.startPayment(OFFICE); await checked(desk, now);
  await desk.enterCode(await read(desk, "approve"));
  assert.equal(desk.view().status, "held");
  assert.match(desk.view().text, /tax office's answer/);
  desk.payment.decision = null;
  await desk.recordAnswers((await checkContact(desk.packets().contact_check, now.t)).sly_data);
  assert.equal(desk.view().status, "held");
  await desk.enterCode(await read(desk, "approve"));
  assert.equal(desk.view().status, "ready");
});

test("a customer who contacted the tax office first is not doubted", () => {
  const { desk } = makeDesk();
  desk.startPayment({ ...OFFICE, contact: "i_contacted_them", toldSecret: false });
  assert.equal(desk.packets().contact_check, undefined);
  assert.ok(!desk.openChecks().includes("tax_office_check"));
});

test("one partner's signed answer cannot pass for another's", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(OFFICE);
  const line = (await recentMove(desk.packets().line_check, now.t)).sly_data.line_answer;
  await desk.recordAnswers({ contact_answer: { person: "AC-20418", challenge: desk.payment.officeChallenge, contacted: true, checkedAt: now.t, signature: line.signature } });
  assert.equal(desk.payment.contacted, null);
  assert.notEqual(desk.packets().line_check.challenge, desk.packets().contact_check.challenge);
});

test("follow-up answers only add caution, and a yes or a claim cannot be taken back", () => {
  const { desk } = makeDesk();
  desk.startPayment({ payeeName: "Green Row Gardening", amountDollars: 60, contact: "i_contacted_them", toldSecret: false });
  assert.equal(desk.view().status, "ready");
  for (const id of ["on_phone", "coached", "remote"]) { const before = desk.payment.risk.points; desk.noteAnswer(id, "no"); assert.equal(desk.payment.risk.points, before); }
  assert.equal(desk.noteAnswer("coached", "yes").status, "held");
  assert.equal(desk.noteAnswer("coached", "no").status, "held");
  assert.equal(desk.payment.answers.coached, "yes");
  assert.equal(desk.noteClaim("bank").ok, true);
  assert.equal(desk.noteClaim("unknown").ok, false);
  assert.equal(desk.noteAnswer("release_it", "yes").ok, false);
});

test("a new warning cancels an earlier approval, its link and its code", async () => {
  const { desk, now } = makeDesk();
  desk.startPayment(TAX); await checked(desk, now);
  const old = await read(desk, "approve");
  await desk.enterCode(old);
  assert.equal(desk.view().status, "ready");
  assert.equal(desk.noteAnswer("remote", "yes").status, "held");
  assert.equal(desk.payment.lookLink, "");
  assert.equal((await desk.enterCode(old)).ok, false);
});

test("the detective reads outside sites, so it has no way to send, approve or start a payment", async () => {
  const net = JSON.parse(await readFile(new URL(`${D}/bank/fernhill_savings.network.json`, import.meta.url), "utf8"));
  const tools = Object.fromEntries(net.tools.map((t) => [t.name, t.tools || []]));
  for (const banned of ["website_send_payment", "website_enter_code", "website_start_payment", "website_cancel_payment"]) assert.ok(!tools.detective.includes(banned), banned);
  assert.deepEqual(net.tools.find((t) => t.name === "tax_office_check").allow.to_downstream.sly_data, ["contact_check"]);
});

test("an answer needs the customer's own words, and a no needs a later message", async () => {
  const { Heard } = await import("../dist/local/bank/heard.js");
  const first = "Pay Daniel $4,800. He said not to tell anyone.";
  Heard.start = { id: "P-1", count: 1 };
  assert.match(Heard.problem("he is on the phone", "yes", "P-1", [first]), /not the customer's words/);
  assert.match(Heard.problem("", "yes", "P-1", [first]), /not the customer's words/);
  assert.equal(Heard.problem("said NOT to tell anyone", "yes", "P-1", [first]), "");
  assert.match(Heard.problem("said not to tell anyone", "no", "P-1", [first]), /has not answered/);
  assert.equal(Heard.problem("No, he hung up", "no", "P-1", [first, "no he hung up."]), "");
});

test("clear words set the claim when it was left out, and only ever add a check", async () => {
  const { claimFrom } = await import("../dist/local/bank/shared/story.js");
  assert.equal(claimFrom(undefined, "they_contacted_me", "He called me about a tax fine"), "tax_office");
  assert.equal(claimFrom("unknown", "not_sure", "They say I owe back taxes"), "tax_office");
  assert.equal(claimFrom("unknown", "they_contacted_me", "My grandson is in jail"), "family");
  assert.equal(claimFrom("business", "they_contacted_me", "tax fine"), "business", "a stated claim stays");
  assert.equal(claimFrom("unknown", "i_contacted_them", "my tax bill"), "unknown");
  assert.equal(claimFrom("unknown", "they_contacted_me", "Tax accountant invoice"), "unknown");
});

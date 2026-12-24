import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const D = "../dist/local";
const { BankDesk } = await import(`${D}/bank/desk.js`);
const { weigh, verdict } = await import(`${D}/bank/rules.js`);
const code = await import(`${D}/bank/shared/payment-code.js`);
const signed = await import(`${D}/bank/shared/signed-answer.js`);
const { CARRIER_KEY } = await import(`${D}/bank/carrier-key.js`);
const { recentMove } = await import(`${D}/carrier/lines.js`);
const { prepareLook, questionsFor } = await import(`${D}/second-look/look.js`);
const LOOK = "http://localhost:8083";

const TAX = { payeeName: "Daniel Reyes", account: "7741", amountDollars: "4800", reason: "tax fine", contact: "they_contacted_me", toldSecret: true };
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
  for (const change of [{ cents: 480001 }, { cents: 2000 }, { account: "7742" }, { payee: "Daniel Reyez" }, { reason: "gift" }, { secret: false }, { contact: "not_sure" }, { id: "P-other" }]) {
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
  for (const bad of [null, {}, [], { v: 1 }]) assert.equal(prepareLook(bad, LOOK).ok, false);
});

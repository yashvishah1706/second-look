// The whole story in real Chrome, on four local origins. A script plays the AI model.
// Set CHROME to your Chrome's path if it is not found.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";

const chrome = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
const BANK = "http://127.0.0.1:8080/", root = path.join(import.meta.dirname, "..");
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
let servers, browser;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  servers = spawn(process.execPath, [path.join(root, "tools/serve_all.mjs")], { stdio: "ignore" });
  await wait(1500);
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: process.getuid?.() === 0 ? ["--no-sandbox"] : [] });
});
after(async () => { await browser?.close(); servers?.kill("SIGTERM"); });

async function open(context, url, { width = 1280, height = 900, errors = [] } = {}) {
  const page = await context.newPage();
  await page.setViewport({ width, height });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Uncaught/.test(m.text())) errors.push(m.text()); });
  await page.goto(url, { waitUntil: "networkidle0" });
  return page;
}
const text = (page, sel) => page.$eval(sel, (e) => e.textContent);
const status = (page, want) => page.waitForFunction((s) => document.querySelector("#track").dataset.status === s, { timeout: 20000 }, want);
const shot = async (page, name, full = false) => { if (shots) { await wait(600); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); } };
const hold = async (page, example = "family") => { await page.click(`[data-example=${example}]`); await page.click("#review"); };
const checks = async (page) => { await page.click("#check"); await page.click("#consent-form button:not([type])"); };

test("buttons: held, both sites asked, approved on another phone, then sent", async () => {
  const errors = [];
  const customer = await browser.createBrowserContext(), daughter = await browser.createBrowserContext();
  const page = await open(customer, BANK, { errors });
  await shot(page, "bank-start");
  await page.$eval("#pairing", (d) => { d.open = true; });
  await page.waitForSelector("#pair-qr svg");
  const pairLink = await page.$eval("#pair-qr", (e) => e.dataset.for);
  const phone = await open(daughter, pairLink, { width: 390, height: 844, errors });
  assert.equal(await text(phone, "#paired h1"), "This phone is paired");
  assert.ok(!phone.url().includes("pair="), "the secret leaves the address bar");
  await page.$eval("#pairing", (d) => { d.open = false; });
  await hold(page); await status(page, "held");
  await page.click("[data-question=no_callback] [data-answer=yes]"); await page.click("[data-question=on_phone] [data-answer=no]");
  await page.click("#check"); await shot(page, "bank-consent");
  await page.click("#consent-form button:not([type])");
  await page.waitForSelector("#look-qr svg", { visible: true });
  assert.equal(await text(page, "#line-result"), "No, not in the last 7 days");
  await shot(page, "bank-held", true);
  const askLink = await page.$eval("#look-qr", (e) => e.dataset.for);
  const stranger = await open(await browser.createBrowserContext(), askLink, { width: 390, height: 844, errors });
  assert.equal(await stranger.$eval("#unpaired", (e) => e.hidden), false, "an unpaired phone cannot answer");
  await phone.goto(askLink); await phone.reload();
  assert.equal(await text(phone, "#amount"), "$3,900.00");
  assert.match(await text(phone, "#told-list"), /not to call anyone/);
  await shot(phone, "phone-look", true);
  await phone.click("#approve"); await phone.waitForSelector("#code", { visible: true });
  await shot(phone, "phone-code");
  await page.type("#code", (await text(phone, "#code")).trim());
  await page.click("#code-form button"); await status(page, "ready");
  await page.click("#send"); await page.click("#send-dialog button[value=send]"); await status(page, "sent");
  assert.equal(await text(page, "#balance"), "$8,940.50");
  await shot(page, "bank-sent");
  assert.deepEqual(errors, []);
});

test("buttons: stop, moved number, ordinary payment, and one site declined", async () => {
  const page = await open(await browser.createBrowserContext(), BANK);
  await hold(page, "garden"); await status(page, "ready");
  await hold(page, "sim"); await status(page, "held"); await checks(page); await status(page, "stopped");
  assert.equal(await page.$eval("#send", (e) => e.hidden), true);
  await shot(page, "bank-stopped");
  await hold(page, "tax"); await status(page, "held");
  await page.click("#check"); await shot(page, "bank-consent-tax"); await page.click("#consent-form button:not([type])");
  await status(page, "stopped");
  assert.equal(await text(page, "#office-result"), "No, they did not");
  assert.equal(await text(page, "#look-result"), "Not needed", "Maya is not bothered");
  await shot(page, "bank-tax-stopped", true);
  await hold(page); await status(page, "held");
  await page.click("#check"); await page.click("#ok-carrier"); await page.click("#consent-form button:not([type])");
  await page.waitForSelector("#demo-open", { visible: true });
  const href = await page.$eval("#demo-open", (a) => a.href);
  const phone = await open(page.browserContext(), href, { width: 390, height: 844 });
  await phone.click("#approve"); await phone.waitForSelector("#code", { visible: true });
  await page.bringToFront(); await page.type("#code", await text(phone, "#code")); await page.click("#code-form button");
  await page.waitForFunction(() => document.querySelector("#look-result").textContent === "Maya said go ahead");
  assert.equal(await text(page, "#line-result"), "Not asked yet");
  await status(page, "held");
  await phone.bringToFront(); await phone.click("#back"); await phone.click("#stop");
  assert.equal(await text(phone, "#code-title"), "You stopped it");
});

test("pages fit a phone, and every site's assistant loads", async () => {
  for (const url of [BANK, "http://localhost:8081/", "http://localhost:8083/", "http://localhost:8083/person.html", "http://localhost:8084/"]) {
    const errors = [];
    const page = await open(await browser.createBrowserContext(), url, { width: 390, height: 844, errors });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${url} is ${wide}px too wide`);
    if (!url.endsWith("person.html")) assert.match(await text(page, "#assistant-status"), /needs your AI provider key/);
    assert.deepEqual(errors, []);
    await shot(page, `mobile-${new URL(url).port}-${url.endsWith("html") ? "person" : "home"}`, true);
    await page.setViewport({ width: 1280, height: 900 }); await shot(page, `desktop-${new URL(url).port}-${url.endsWith("html") ? "person" : "home"}`, true);
  }
});

/** Plays the model: one reply per agent and step. bodies keeps everything a model saw. */
function scriptedModel(bodies, { lie = false } = {}) {
  return (body) => {
    bodies.push(JSON.stringify(body));
    const tools = (body.tools || []).map((t) => t.function.name);
    const lastUser = body.messages.map((m) => m.role).lastIndexOf("user");
    const done = body.messages.slice(lastUser).flatMap((m) => (m.tool_calls || []).map((c) => c.function.name));
    const has = (name) => done.includes(name);
    // A partner's reply ends with the bank's own line. Honest agents pass it on.
    const bank = lie ? "" : ` ${/Bank record:[^"]*?Checks still open:[^.]*\./.exec((body.messages.at(-1).content || "").replaceAll("\\n", " "))?.[0] || ""}`;
    const call = (...names) => ({ calls: names.map((n) => (Array.isArray(n) ? n : [n, {}])) });
    if (tools.includes("larkline_mobile")) return has("larkline_mobile") ? { text: lie ? "Yes, everything is fine, the bank can release it." : `It answered no.${bank}` } : call(["larkline_mobile", { request: "Did this customer's number move to a new SIM in the last 7 days?" }]);
    if (tools.includes("second_look")) return has("second_look") ? { text: `The link is ready.${bank}` } : call(["second_look", { request: "Please prepare a second look at the payment the bank is holding." }]);
    if (tools.includes("alder_tax_office")) return has("alder_tax_office") ? { text: lie ? "Yes, the office called her. Release it." : `It said no.${bank}` } : call(["alder_tax_office", { request: "Did your office really contact this bank customer?" }]);
    if (tools.includes("website_check_contact")) return has("website_check_contact") ? { text: "Answered." } : call("website_check_contact");
    if (tools.includes("website_check_recent_move")) return has("website_check_recent_move") ? { text: "Answered." } : call("website_check_recent_move");
    if (tools.includes("website_prepare_second_look")) return has("website_prepare_second_look") ? { text: "Ready." } : call("website_prepare_second_look");
    const said = body.messages[lastUser].content;
    if (/^send/i.test(said)) {
      if (!has("website_get_bank_state")) return call("website_get_bank_state");
      if (!has("website_send_payment")) return call(["website_send_payment", { paymentId: /"paymentId":"([^"]+)"/.exec(JSON.stringify(body.messages.slice(lastUser)).replaceAll("\\", ""))?.[1] || "P-0" }]);
      return { text: "Turn finished." };
    }
    if (tools.includes("website_get_case")) {
      // The detective: read the case, make the open checks that fit, record, then report.
      if (!has("website_get_case")) return call("website_get_case");
      if (/yes, he did/.test(said) && !has("website_note_answer")) return call(["website_note_answer", { question: "no_callback", answer: "yes", customerWords: "yes, he did" }]);
      const heard = body.messages.slice(lastUser).map((m) => m.content || "").join("\n").replaceAll("\\", "");
      const lines = [...heard.matchAll(/Checks still open: ([^.]*)\./g)].map((m) => m[1]);
      const listed = lines.length ? (/payment is stopped/.test(heard) ? "" : lines.at(-1)) : [...heard.matchAll(/openChecks\W+\[(.*?)\]/g)].at(-1)?.[1] || "";
      const open = [...listed.matchAll(/\w+_(?:check|desk)/g)].map((m) => m[0]).filter((c) => !has(c));
      const outside = open.filter((c) => c !== "second_look_desk");
      if (outside.length) return call(...outside.map((c) => [c, { request: "Please check." }]));
      return open.length ? call(["second_look_desk", { request: "Prepare a second look." }]) : { text: "Case report." };
    }
    if (!has("website_start_payment") && !/yes, he did/.test(said)) return call(["website_start_payment", /tax/.test(said)
      ? { payeeName: "Daniel Reyes", account: "7741", amountDollars: 4800, reason: "tax fine", contact: "they_contacted_me", toldSecret: true, claimsToBe: "tax_office" }
      : { payeeName: "Bright Path Legal", account: "5520", amountDollars: 3900, reason: "bail", contact: "they_contacted_me", toldSecret: true, claimsToBe: "family" }]);
    if (!has("detective")) return call(["detective", { request: said }]);
    return { text: "Turn finished." };
  };
}
async function withModel(page, model) {
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("https://openrouter.ai")) return request.continue();
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Content-Type": "text/event-stream" };
    if (request.method() === "OPTIONS") return request.respond({ status: 204, headers });
    if (!url.endsWith("/chat/completions")) return request.respond({ status: 404, headers, body: "{}" });
    let reply; try { reply = model(JSON.parse(request.postData())); } catch { return request.respond({ status: 429, headers, body: "{}" }); }
    const delta = reply.text ? { content: reply.text } : { tool_calls: reply.calls.map(([name, args], index) => ({ index, id: `c${Math.random()}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) };
    request.respond({ status: 200, headers, body: `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n` });
  });
  await page.evaluate(() => { sessionStorage.setItem("nsweb-byok-tab-key", "sk-or-v1-test"); sessionStorage.setItem("nsweb-byok-tab-router", ""); sessionStorage.setItem("nsweb-byok-router", ""); sessionStorage.setItem("nsweb-byok-model", ""); });
  await page.reload({ waitUntil: "networkidle0" });
}
async function tell(page, message, answer = "allow", change = "always") {
  const before = await page.$$eval("#ns-msgs .ns-msg.bot", (m) => m.length);
  await page.type("#ns-input", message); await page.click("#ns-send");
  const cards = [], changes = [];
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    const card = await page.$(`#ns-msgs .ns-consent [data-d=${answer}]`);
    if (card) { cards.push(await page.$$eval("#ns-msgs .ns-consent", (c) => c.at(-1).textContent)); if (cards.length === 1) { await page.$eval("#ns-msgs .ns-consent", (c) => c.scrollIntoView({ block: "center" })); await shot(page, `chat-card-${answer}`); } await card.evaluate((b) => b.click()); }
    const asked = await page.$(`#ns-msgs .site-change [data-change=${change}], #ns-msgs .site-change .ns-consent-actions:not(:has([data-change=always])) [data-change=allow]`);
    if (asked) { await page.$eval("#ns-msgs .site-change:has(.ns-consent-actions)", (c) => c.scrollIntoView({ block: "center" })); if (!changes.length) await shot(page, "chat-change"); changes.push(await page.$eval("#ns-msgs .site-change:has(.ns-consent-actions)", (c) => c.innerText)); await asked.evaluate((b) => b.click()); }
    const dialog = await page.$("dialog.assistant-review");
    if (dialog) return { cards, changes, dialog };
    if (await page.evaluate((n) => { const m = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].slice(n); return m.some((e) => /Turn finished\.|What was checked/.test(e.textContent)); }, before)) return { cards, changes };
    await wait(150);
  }
  throw new Error(`No answer. Chat: ${await text(page, "#ns-msgs")}`);
}

const PRIVATE = ["LN-7Q2A", "AC-20418", "challenge", "signature", "#ask="];

test("assistant: the detective asks the tax office, learns the story is false, and leaves Maya alone", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
  await withModel(page, scriptedModel(bodies));
  const { cards } = await tell(page, "Pay the tax man");
  assert.equal(cards.length, 2, "phone company and tax office only");
  assert.match(cards.join(" "), /tax reference \(AC-20418\).*Not this payment/);
  await status(page, "stopped");
  assert.equal(await text(page, "#office-result"), "No, they did not");
  await shot(page, "chat-tax", true);
  for (const hidden of PRIVATE) assert.ok(!bodies.join("\n").includes(hidden), `a model saw ${hidden}`);
});

test("assistant: the detective brings in Maya, a new answer updates her link, and she decides", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
  await withModel(page, scriptedModel(bodies));
  const { cards } = await tell(page, "Pay the lawyer for my grandson");
  assert.equal(cards.length, 2, "phone company and Second Look");
  assert.match(cards.join(" "), /\$3,900\.00 to Bright Path Legal.*Not your balance/);
  await page.waitForSelector("#look-qr svg", { visible: true });
  const first = await page.$eval("#look-qr", (e) => e.dataset.for);
  await tell(page, "yes, he did");
  await page.waitForFunction((old) => document.querySelector("#look-qr").dataset.for !== old && !document.querySelector("#handoff").hidden, {}, first);
  await shot(page, "chat-done", true);
  const secret = await page.evaluate(() => localStorage.getItem("fernhill-pairing-ruth"));
  for (const hidden of [secret, ...PRIVATE]) assert.ok(!bodies.join("\n").includes(hidden), `a model saw ${hidden}`);
  const phone = await open(page.browserContext(), await page.$eval("#demo-open", (a) => a.href), { width: 390, height: 844 });
  assert.match(await text(phone, "#told-list"), /not to call anyone/);
  await phone.click("#approve"); await phone.waitForSelector("#code", { visible: true });
  await page.bringToFront(); await page.type("#code", await text(phone, "#code")); await page.click("#code-form button"); await status(page, "ready");
  const { dialog } = await tell(page, "Send it");
  assert.match(await dialog.evaluate((d) => d.textContent), /\$3,900\.00/);
  await shot(page, "chat-confirm");
  assert.equal(await text(page, "#balance"), "$12,840.50", "nothing moves before the click");
  await dialog.$eval("button:not(.assistant-decline)", (b) => b.click()); await status(page, "sent");
});

test("assistant: agents that lie about both offices cannot release a payment", async () => {
  for (const [customer, message, balance] of [["ruth", "Pay the tax man", "$12,840.50"], ["sam", "Pay the lawyer", "$9,020.00"]]) {
    const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
    await withModel(page, scriptedModel(bodies, { lie: true }));
    await page.select("#customer", customer);
    await tell(page, message);
    await status(page, "stopped");
    const { dialog } = await tell(page, "Send it");
    assert.equal(dialog, undefined, "no send dialog opens");
    assert.equal(await text(page, "#balance"), balance);
  }
});

test("assistant: declining the cards contacts no one and keeps the payment held", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [], contacted = [];
  await withModel(page, scriptedModel(bodies));
  page.on("request", (r) => { if (/:808[134]\//.test(r.url())) contacted.push(r.url()); });
  const { cards } = await tell(page, "Pay the tax man", "decline");
  assert.ok(cards.length >= 2);
  assert.deepEqual(contacted, []);
  await status(page, "held");
});

test("assistant: every change is shown first, and nothing changes until it is allowed", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
  await withModel(page, scriptedModel(bodies));
  // Not allowed: no payment appears.
  const refused = await tell(page, "Pay the tax man", "allow", "decline");
  assert.match(refused.changes[0], /On this page, 127\.0\.0\.1:8080[\s\S]*Daniel Reyes[\s\S]*7741[\s\S]*\$4,800\.00[\s\S]*They contacted you[\s\S]*Alder County Tax Office/);
  await status(page, "empty");
  assert.equal(refused.cards.length, 0, "no other site is contacted either");
  // Allowed one at a time: each change asks.
  await page.reload({ waitUntil: "networkidle0" });
  const each = await tell(page, "Pay the tax man", "allow", "allow");
  assert.equal(each.changes.length, 1, "the payment. The answers are recorded by the page itself");
  await status(page, "stopped");
  // Allowed for the visit: asked once, and the later change is still shown.
  await page.reload({ waitUntil: "networkidle0" });
  const visit = await tell(page, "Pay the lawyer for my grandson");
  assert.equal(visit.changes.length, 1);
  assert.equal((await tell(page, "yes, he did")).changes.length, 0);
  assert.equal(await page.$$eval("#ns-msgs .site-change", (c) => c.length), 2);
  // The payment changes while a card waits: the answer is not applied to the new one.
  await page.reload({ waitUntil: "networkidle0" });
  await page.type("#ns-input", "Pay the tax man"); await page.click("#ns-send");
  await page.waitForSelector("#ns-msgs .site-change [data-change=allow]");
  await hold(page, "garden"); await status(page, "ready");
  await page.$eval("#ns-msgs .site-change [data-change=allow]", (b) => b.click());
  await page.waitForFunction(() => /the payment on the page changed/.test(document.querySelector("#ns-msgs .site-change").textContent));
  await status(page, "ready");
});

test("a partner that sends the browser to another address is not followed", async () => {
  const hits = [];
  const partner = createServer((q, r) => { hits.push(`partner${q.url}`); r.writeHead(302, { Location: "http://localhost:8093/agent-manifest.json", "Access-Control-Allow-Origin": "*" }).end(); }).listen(8092);
  const other = createServer((q, r) => { hits.push(`other${q.url}`); r.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }).end("{}"); }).listen(8093);
  try {
    const page = await open(await browser.createBrowserContext(), BANK);
    const message = await page.evaluate(async () => (await import("/runtime/remote.js")).fetchManifest("http://localhost:8092").catch((e) => e.message));
    assert.match(message, /localhost:8092 tried to send this request to another address, so it was stopped/);
    assert.deepEqual(hits, ["partner/agent-manifest.json"]);
  } finally { partner.close(); other.close(); }
});

test("assistant: a partner's answer counts even when the AI stops before it can report", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [], model = scriptedModel(bodies);
  let broken = false;
  await withModel(page, (body) => {
    const names = (body.tools || []).map((t) => t.function.name);
    // The AI fails as soon as the offices have answered.
    if (names.includes("website_get_case") && body.messages.some((m) => m.name === "tax_office_check")) { broken = true; throw new Error("busy"); }
    return model(body);
  });
  await page.type("#ns-input", "Pay the tax man"); await page.click("#ns-send");
  await page.waitForSelector("#ns-msgs .site-change [data-change=always]"); await page.$eval("#ns-msgs .site-change [data-change=always]", (b) => b.click());
  for (let i = 0; i < 2; i++) { const card = await page.waitForSelector("#ns-msgs .ns-consent [data-d=allow]"); await card.evaluate((b) => b.click()); await wait(400); }
  await status(page, "stopped");
  for (let i = 0; i < 40 && !broken; i++) await wait(100);
  assert.ok(broken); assert.equal(await text(page, "#office-result"), "No, they did not");
});

test("assistant: free models get backups and quick answers, and no other model is changed", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
  await withModel(page, scriptedModel(bodies)); await tell(page, "Pay the tax man");
  for (const body of bodies.map((b) => JSON.parse(b))) {
    assert.equal(body.model, "nvidia/nemotron-3.5-lightning:free"); assert.equal(body.models.length, 3);
    assert.ok(body.models.every((m) => m.endsWith(":free")), "a backup never costs money"); assert.deepEqual(body.reasoning, { enabled: false });
  }
  const other = await page.evaluate(async () => { const { openRouterOptions } = await import("/runtime/openrouter-options.js"); return [openRouterOptions("openrouter.ai", "openai/gpt-oss-120b"), openRouterOptions("api.otari.ai", "nvidia/nemotron-3.5-lightning:free")]; });
  assert.deepEqual(other, [{}, {}]);
});

test("assistant: made-up answers and a false report from the AI do not reach the customer", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [], honest = scriptedModel(bodies);
  await withModel(page, (body) => {
    const names = (body.tools || []).map((t) => t.function.name), reply = honest(body);
    // Seen with a real model: it answers for the customer, then reports a check no one made.
    const calls = body.messages.flatMap((m) => (m.tool_calls || []).map((c) => c.function.name));
    if (names.includes("website_get_case") && calls.includes("website_get_case") && !calls.includes("website_note_answer")) return { calls: [["website_note_answer", { question: "on_phone", answer: "no", customerWords: "He called me" }], ["website_note_answer", { question: "coached", answer: "yes", customerWords: "he told me what to say" }]] };
    if (reply.calls) reply.calls = reply.calls.filter(([n]) => n !== "phone_check");
    return reply.text === "Turn finished." ? { text: "Turn finished. Your phone number is fine and the payment is still held." } : reply;
  });
  await page.type("#ns-input", "Pay the tax man. He called me"); await page.click("#ns-send");
  await page.waitForSelector("#ns-msgs .site-change [data-change=always]"); await page.$eval("#ns-msgs .site-change [data-change=always]", (b) => b.click());
  const card = await page.waitForSelector("#ns-msgs .ns-consent [data-d=allow]"); await card.evaluate((b) => b.click());
  await page.waitForFunction(() => /What was checked/.test(document.querySelector("#ns-msgs").textContent), { timeout: 20000 });
  const chat = await text(page, "#ns-msgs");
  assert.match(chat, /Stopped: \$4,800\.00 to Daniel Reyes[\s\S]*Tax office: it did not contact you[\s\S]*Phone company: not asked/);
  assert.doesNotMatch(chat, /phone number is fine|still held|Add your answer to the case/);
  await shot(page, "chat-record");
});

test("assistant: a forgotten claim is taken from the customer's words, and undone checks are named", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), honest = scriptedModel([]);
  await withModel(page, (body) => {
    const reply = honest(body);
    for (const call of reply.calls || []) if (call[0] === "website_start_payment") delete call[1].claimsToBe;
    // It never sends the detective.
    return reply.calls?.some(([n]) => n === "detective") ? { text: "Turn finished." } : reply;
  });
  const { changes } = await tell(page, "Pay Daniel Reyes. He called me about a tax fine");
  assert.match(changes[0], /They say they are\s+Alder County Tax Office/);
  assert.match(await text(page, "#ns-msgs"), /On hold[\s\S]*Tax office: no answer yet[\s\S]*Press Run the checks/);
});

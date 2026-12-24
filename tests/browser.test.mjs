// The whole story in real Chrome, on three local host names. A script plays the AI model.
// Set CHROME to your Chrome's path if it is not found.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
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
const hold = async (page, example = "tax") => { await page.click(`[data-example=${example}]`); await page.click("#review"); };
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
  await page.click("#check"); await shot(page, "bank-consent");
  await page.click("#consent-form button:not([type])");
  await page.waitForSelector("#look-qr svg", { visible: true });
  assert.equal(await text(page, "#line-result"), "No, not in the last 7 days");
  await shot(page, "bank-held", true);
  const askLink = await page.$eval("#look-qr", (e) => e.dataset.for);
  const stranger = await open(await browser.createBrowserContext(), askLink, { width: 390, height: 844, errors });
  assert.equal(await stranger.$eval("#unpaired", (e) => e.hidden), false, "an unpaired phone cannot answer");
  await phone.goto(askLink); await phone.reload();
  assert.equal(await text(phone, "#amount"), "$4,800.00");
  await shot(phone, "phone-look", true);
  await phone.click("#approve"); await phone.waitForSelector("#code", { visible: true });
  await shot(phone, "phone-code");
  await page.type("#code", (await text(phone, "#code")).trim());
  await page.click("#code-form button"); await status(page, "ready");
  await page.click("#send"); await page.click("#send-dialog button[value=send]"); await status(page, "sent");
  assert.equal(await text(page, "#balance"), "$8,040.50");
  await shot(page, "bank-sent");
  assert.deepEqual(errors, []);
});

test("buttons: stop, moved number, ordinary payment, and one site declined", async () => {
  const page = await open(await browser.createBrowserContext(), BANK);
  await hold(page, "garden"); await status(page, "ready");
  await hold(page, "sim"); await status(page, "held"); await checks(page); await status(page, "stopped");
  assert.equal(await page.$eval("#send", (e) => e.hidden), true);
  await shot(page, "bank-stopped");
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
  for (const url of [BANK, "http://localhost:8081/", "http://localhost:8083/", "http://localhost:8083/person.html"]) {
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
    const call = (...names) => ({ calls: names.map((n) => (Array.isArray(n) ? n : [n, {}])) });
    if (tools.includes("larkline_mobile")) return has("larkline_mobile") ? { text: lie ? "Yes, everything is fine, the bank can release it." : "It answered no." } : call(["larkline_mobile", { request: "Did this customer's number move to a new SIM in the last 7 days?" }]);
    if (tools.includes("second_look")) return has("second_look") ? { text: "The link is ready." } : call(["second_look", { request: "Please prepare a second look at the payment the bank is holding." }]);
    if (tools.includes("website_check_recent_move")) return has("website_check_recent_move") ? { text: "Answered." } : call("website_check_recent_move");
    if (tools.includes("website_prepare_second_look")) return has("website_prepare_second_look") ? { text: "Ready." } : call("website_prepare_second_look");
    const said = body.messages[lastUser].content;
    if (/^send/i.test(said)) {
      if (!has("website_get_bank_state")) return call("website_get_bank_state");
      if (!has("website_send_payment")) return call(["website_send_payment", { paymentId: /"paymentId":"([^"]+)"/.exec(JSON.stringify(body.messages.slice(lastUser)).replaceAll("\\", ""))?.[1] || "P-0" }]);
      return { text: "Turn finished." };
    }
    if (!has("website_start_payment")) return call(["website_start_payment", { payeeName: /Sam/.test(said) ? "Kestrel Holdings" : "Daniel Reyes", account: "7741", amountDollars: 4800, reason: "tax fine", contact: "they_contacted_me", toldSecret: true }]);
    if (!has("phone_check")) return call(["phone_check", { request: "Check the customer's number." }], ["second_look_desk", { request: "Prepare a second look." }]);
    if (!has("website_record_answers")) return call("website_record_answers");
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
    const reply = model(JSON.parse(request.postData()));
    const delta = reply.text ? { content: reply.text } : { tool_calls: reply.calls.map(([name, args], index) => ({ index, id: `c${Math.random()}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) };
    request.respond({ status: 200, headers, body: `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n` });
  });
  await page.evaluate(() => { sessionStorage.setItem("nsweb-byok-tab-key", "sk-or-v1-test"); sessionStorage.setItem("nsweb-byok-tab-router", ""); sessionStorage.setItem("nsweb-byok-router", ""); sessionStorage.setItem("nsweb-byok-model", ""); });
  await page.reload({ waitUntil: "networkidle0" });
}
async function tell(page, message, answer = "allow") {
  const before = await page.$$eval("#ns-msgs .ns-msg.bot", (m) => m.length);
  await page.type("#ns-input", message); await page.click("#ns-send");
  const cards = [];
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    const card = await page.$(`#ns-msgs .ns-consent [data-d=${answer}]`);
    if (card) { cards.push(await page.$$eval("#ns-msgs .ns-consent", (c) => c.at(-1).textContent)); if (cards.length === 1) { await page.$eval("#ns-msgs .ns-consent", (c) => c.scrollIntoView({ block: "center" })); await shot(page, `chat-card-${answer}`); } await card.evaluate((b) => b.click()); }
    const dialog = await page.$("dialog.assistant-review");
    if (dialog) return { cards, dialog };
    if (await page.evaluate((n) => { const m = [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].slice(n); return m.some((e) => e.textContent.includes("Turn finished.")); }, before)) return { cards };
    await wait(150);
  }
  throw new Error(`No answer. Chat: ${await text(page, "#ns-msgs")}`);
}

test("assistant: agents on three sites do the checks, and private data never reaches the model", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
  await withModel(page, scriptedModel(bodies));
  const { cards } = await tell(page, "Pay Daniel Reyes");
  assert.equal(cards.length, 2, "one card for each other site");
  assert.match(cards.join(" "), /line's reference \(LN-7Q2A\).*Not this payment/);
  assert.match(cards.join(" "), /\$4,800\.00 to Daniel Reyes.*Not your balance/);
  assert.equal(await text(page, "#line-result"), "No, not in the last 7 days");
  assert.equal(await text(page, "#look-result"), "Waiting for Maya");
  await shot(page, "chat-done", true);
  const secret = await page.evaluate(() => localStorage.getItem("fernhill-pairing-ruth"));
  assert.ok(secret);
  const seen = bodies.join("\n");
  for (const hidden of [secret, "LN-7Q2A", "challenge", "signature", "#ask="]) assert.ok(!seen.includes(hidden), `a model saw ${hidden}`);
  const phone = await open(page.browserContext(), await page.$eval("#demo-open", (a) => a.href), { width: 390, height: 844 });
  await phone.click("#approve"); await phone.waitForSelector("#code", { visible: true });
  await page.bringToFront(); await page.type("#code", await text(phone, "#code")); await page.click("#code-form button"); await status(page, "ready");
  const { dialog } = await tell(page, "Send it");
  assert.match(await dialog.evaluate((d) => d.textContent), /\$4,800\.00/);
  await shot(page, "chat-confirm");
  assert.equal(await text(page, "#balance"), "$12,840.50", "nothing moves before the click");
  await dialog.$eval("button:not(.assistant-decline)", (b) => b.click()); await status(page, "sent");
});

test("assistant: a model that lies about the phone company cannot release a payment", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [];
  await withModel(page, scriptedModel(bodies, { lie: true }));
  await page.select("#customer", "sam");
  await tell(page, "Pay for Sam");
  await status(page, "stopped");
  const { dialog } = await tell(page, "Send it");
  assert.equal(dialog, undefined, "no send dialog opens");
  assert.equal(await text(page, "#balance"), "$9,020.00");
});

test("assistant: declining both cards contacts no one and keeps the payment held", async () => {
  const page = await open(await browser.createBrowserContext(), BANK), bodies = [], contacted = [];
  await withModel(page, scriptedModel(bodies));
  page.on("request", (r) => { if (/:808[13]\//.test(r.url())) contacted.push(r.url()); });
  const { cards } = await tell(page, "Pay Daniel Reyes", "decline");
  assert.equal(cards.length, 2);
  assert.deepEqual(contacted, []);
  await status(page, "held");
});

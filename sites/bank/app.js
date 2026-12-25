// The bank's page. It draws the desk's state and turns clicks into desk calls.
import { BankDesk, CUSTOMERS } from "./desk.js";
import { askPartner, PARTNERS } from "./partners.js";
import { dollars } from "./shared/payment-code.js";
import { CLAIMS } from "./shared/story.js";
import qrcode from "./shared/qrcode.js";

const EXAMPLES = {
  tax: { customer: "ruth", payeeName: "Daniel Reyes", account: "7741", amountDollars: "4800", reason: "Man from the tax office says I owe a fine today", contact: "they_contacted_me", toldSecret: true, claimsToBe: "tax_office" },
  family: { customer: "ruth", payeeName: "Bright Path Legal", account: "5520", amountDollars: "3900", reason: "Lawyer says my grandson had an accident and needs bail", contact: "they_contacted_me", toldSecret: true, claimsToBe: "family" },
  garden: { customer: "ruth", payeeName: "Green Row Gardening", account: "3306", amountDollars: "60", reason: "Hedge trimming", contact: "i_contacted_them", toldSecret: false, claimsToBe: "business" },
  sim: { customer: "sam", payeeName: "Kestrel Holdings", account: "2093", amountDollars: "3200", reason: "New account for savings", contact: "not_sure", toldSecret: false, claimsToBe: "unknown" },
};

export class App {
  static desk = new BankDesk({ storage: typeof localStorage === "undefined" ? { getItem: () => null, setItem() {} } : localStorage, secondLook: "%%LOOK%%" });

  static start() {
    const $ = (id) => document.getElementById(id);
    App.$ = $;
    App.desk.onChange(App.draw);
    $("customer").addEventListener("change", (e) => { App.desk.switchCustomer(e.target.value); $("pay").reset(); App.say(""); });
    for (const button of document.querySelectorAll("[data-example]")) button.addEventListener("click", () => App.fill(EXAMPLES[button.dataset.example]));
    $("pay").addEventListener("submit", (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.target));
      const result = App.desk.startPayment({ ...data, toldSecret: data.toldSecret === "yes" });
      App.say(result.ok ? "" : result.reason);
      if (!result.ok) event.target.elements[result.field]?.focus?.();
      else $("slip-title").focus();
    });
    $("check").addEventListener("click", App.openConsent);
    $("consent-form").addEventListener("submit", App.runChecks);
    $("consent-no").addEventListener("click", () => $("consent").close());
    $("code-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const result = await App.desk.enterCode($("code").value);
      App.sayCode(result.ok ? "" : result.reason);
      if (result.ok) $("slip-title").focus();
    });
    $("send").addEventListener("click", App.askSend);
    $("cancel").addEventListener("click", () => { App.desk.cancelPayment(); $("slip-title").focus(); });
    $("copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(App.desk.payment.lookLink); $("copy").textContent = "Copied"; } catch { $("copy").textContent = "Copy failed. Use the QR code"; }
      setTimeout(() => { $("copy").textContent = "Copy the link"; }, 2500);
    });
    App.draw();
  }

  static fill(example) {
    const { $, desk } = App;
    if (desk.payment && !desk.payment.done) desk.cancelPayment();
    desk.switchCustomer(example.customer);
    $("customer").value = example.customer;
    const form = $("pay").elements;
    for (const name of ["payeeName", "account", "amountDollars", "reason"]) form[name].value = example[name];
    form.claimsToBe.value = example.claimsToBe;
    form.contact.value = example.contact;
    form.toldSecret.value = example.toldSecret ? "yes" : "no";
    App.say("");
    $("review").focus();
  }

  static say(text) { App.$("form-error").textContent = text; }
  static sayCode(text) { App.$("code-error").textContent = text; }

  /** What each partner gets, in plain words. Both consent cards use this. */
  static shared() {
    const { payment, customer } = App.desk;
    if (!payment) return { carrier: "", office: "", look: "" };
    const { cents, payee, account } = payment.request;
    return {
      carrier: `Your line's reference (${customer.line}) and a one-time number. Not this payment.`,
      office: `Your tax reference (${customer.taxRef}) and a one-time number. Not this payment.`,
      look: `${dollars(cents)} to ${payee}, account ending ${account}, your name and what you told us. Not your balance.`,
    };
  }

  static openConsent() {
    const { $, desk } = App;
    const share = App.shared();
    $("share-carrier").textContent = share.carrier;
    $("share-office").textContent = share.office;
    $("office-row").hidden = !desk.asksOffice();
    $("look-when").hidden = !desk.asksOffice();
    $("share-look").textContent = share.look;
    $("consent").showModal();
  }

  static async runChecks(event) {
    event.preventDefault();
    const { $, desk } = App;
    const chosen = Object.keys(PARTNERS).filter((key) => $(`ok-${key}`).checked && (key !== "office" || desk.asksOffice()));
    $("consent").close();
    const packets = desk.packets();
    const payment = desk.payment;
    $("check").disabled = true; $("check").textContent = "Asking…";
    const problems = [];
    const askEach = (keys) => Promise.all(keys.map(async (key) => {
      try {
        const answer = await askPartner(PARTNERS[key], packets);
        if (desk.payment === payment) await desk.recordAnswers(answer);
      } catch (error) { problems.push(`${PARTNERS[key].label} did not answer. ${error.message}`); }
    }));
    await askEach(chosen.filter((key) => key !== "look"));
    // Ask for a person's time only when the facts have not settled it.
    if (chosen.includes("look") && desk.payment === payment && desk.view().status === "held") await askEach(["look"]);
    $("check").disabled = false; $("check").textContent = "Run the checks";
    $("check-error").textContent = problems.join(" ");
    App.draw();
    $("slip-title").focus();
  }

  static askSend() {
    const { $, desk } = App;
    const check = desk.checkSend(desk.payment?.request.id);
    if (!check.ok) return;
    $("send-text").textContent = `${dollars(check.payment.cents)} goes to ${check.payment.payee}, account ending ${check.payment.account}. You may not be able to get it back.`;
    const dialog = $("send-dialog");
    dialog.returnValue = "";
    dialog.onclose = () => { if (dialog.returnValue === "send") { desk.sendPayment(check.payment.id); $("slip-title").focus(); } };
    dialog.showModal();
  }

  static qr(target, text, label) {
    if (target.dataset.for === text) return;
    target.dataset.for = text;
    const code = qrcode(0, "L"); code.addData(text); code.make();
    const size = code.getModuleCount(), ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
    let d = "";
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    svg.setAttribute("viewBox", `0 0 ${size + 8} ${size + 8}`); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label);
    path.setAttribute("d", d); svg.append(path); target.replaceChildren(svg);
  }

  static draw() {
    const { $, desk } = App;
    if (!$) return;
    const { customer, payment } = desk, view = desk.view(), first = customer.trusted.first;
    $("track").dataset.status = view.status;
    $("customer").value = customer.id;
    $("from-name").textContent = customer.name;
    $("balance").textContent = dollars(desk.balances[customer.id]);
    $("to-name").textContent = payment ? payment.request.payee : "No one yet";
    $("to-account").textContent = payment ? `Account ending ${payment.request.account}` : "";
    $("slip-title").textContent = payment ? dollars(payment.request.cents) : "No payment yet";
    $("slip-text").textContent = payment ? view.text : "Fill in the form, or pick an example.";
    const held = view.status === "held", live = !!payment && !payment.done;
    $("why").hidden = !(live && payment.risk.hold);
    $("signals").replaceChildren(...(payment?.risk.signals || []).map((s) => { const li = document.createElement("li"); li.textContent = s.text; return li; }));
    $("checks").hidden = !(live && payment.risk.hold);
    if (payment) {
      $("line-result").textContent = payment.notes.line || (payment.moved === null ? "Not asked yet" : payment.moved ? "Yes, in the last 7 days" : "No, not in the last 7 days");
      $("line-result").dataset.tone = payment.moved === null ? "" : payment.moved ? "bad" : "good";
      $("look-result").textContent = payment.decision ? `${first} said ${payment.decision === "approve" ? "go ahead" : "stop"}` : payment.notes.look || (payment.lookLink ? `Waiting for ${first}` : view.status === "stopped" ? "Not needed" : "Not asked yet");
      $("look-result").dataset.tone = payment.decision === "approve" ? "good" : payment.decision === "stop" ? "bad" : "";
    }
    $("office-line").hidden = !desk.asksOffice();
    if (payment) {
      $("office-result").textContent = payment.notes.office || (payment.contacted === null ? "Not asked yet" : payment.contacted ? "Yes, they did" : "No, they did not");
      $("office-result").dataset.tone = payment.contacted === null ? "" : payment.contacted ? "good" : "bad";
    }
    const questions = view.status === "held" ? desk.openQuestions() : [];
    $("ask-more").hidden = !questions.length;
    $("ask-list").replaceChildren(...questions.map(({ id, ask }) => {
      const row = document.createElement("div"), text = document.createElement("p"), buttons = document.createElement("div");
      row.setAttribute("role", "group"); row.setAttribute("aria-label", ask); row.dataset.question = id;
      text.textContent = ask; buttons.className = "yesno";
      for (const [answer, label] of [["yes", "Yes"], ["no", "No"]]) {
        const button = document.createElement("button");
        button.type = "button"; button.className = "quiet"; button.dataset.answer = answer; button.textContent = label;
        button.addEventListener("click", () => { desk.noteAnswer(id, answer); (document.querySelector("#ask-list button") || $("slip-title")).focus(); });
        buttons.append(button);
      }
      row.append(text, buttons);
      return row;
    }));
    $("look-label").textContent = `What does ${first} say?`;
    $("check").hidden = !desk.openChecks().length;
    const asking = held && !!payment.lookLink;
    $("handoff").hidden = !asking;
    if (asking) {
      $("handoff-title").textContent = `Show this to ${first}`;
      $("handoff-text").textContent = `${first} is your ${customer.trusted.relation}. Scan the code with ${first}'s phone, or send the link.`;
      $("demo-open").textContent = `Open ${first}'s phone in a new tab`;
      $("demo-open").href = desk.demoLink();
      $("code-label").textContent = `The 8 digits ${first} reads to you`;
      App.qr($("look-qr"), payment.lookLink, `QR code with the link for ${first}`);
    } else { $("code").value = ""; App.sayCode(""); }
    $("pair-title").textContent = `Pair ${first}'s phone`;
    if ($("pairing").open) App.qr($("pair-qr"), desk.pairingLink(), `QR code that pairs ${first}'s phone`);
    $("send").hidden = view.status !== "ready";
    $("cancel").hidden = !live || view.status === "stopped";
    $("review").disabled = held;
    $("sent").hidden = !desk.sent.length;
    $("sent-list").replaceChildren(...desk.sent.map((s) => { const li = document.createElement("li"); li.textContent = `${s.amount} to ${s.payee}, from ${s.customer}`; return li; }));
  }
}

if (typeof window !== "undefined") {
  document.getElementById("customer").append(...Object.values(CUSTOMERS).map((c) => new Option(c.name, c.id)));
  document.getElementById("pairing").addEventListener("toggle", () => App.draw());
  document.querySelector("[name=claimsToBe]").append(...Object.entries(CLAIMS).map(([id, label]) => new Option(label, id)));
  App.start();
}

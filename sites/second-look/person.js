// The trusted person's phone. No server and no AI model: it reads the link, shows the
// payment, and turns Approve or Stop into a code.
import { cleanRequest, decisionCode, dollars, spokenCode, unpackLink } from "./shared/payment-code.js";
import { questionsFor } from "./look.js";
import { CLAIMS, QUESTIONS } from "./shared/story.js";

const KEY = "second-look-pairings";
const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== id; $(id).querySelector("h1").focus(); };
let memory = [];
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch { return memory; } };

function pair(value) {
  if (value?.v !== 1 || !/^[\w-]{43}$/.test(value.secret || "") || [value.from, value.first, value.person, value.bank].some((t) => typeof t !== "string" || !t || t.length > 60)) throw new Error("bad pairing");
  const next = load().filter((p) => !(p.from === value.from && p.bank === value.bank));
  next.push({ secret: value.secret, from: value.from, first: value.first, person: value.person, bank: value.bank });
  memory = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* kept for this visit */ }
  return value;
}

function ask(request, pairing) {
  $("amount").textContent = dollars(request.cents);
  $("who").textContent = `${pairing.first} wants to send this to ${request.payee}.`;
  $("facts").replaceChildren(...[["Account", `ending ${request.account}`], ["Reason given", request.reason || "None"], ["They say they are", CLAIMS[request.claim]], ["Who made contact", { they_contacted_me: `They contacted ${pairing.first}`, i_contacted_them: `${pairing.first} contacted them`, not_sure: `${pairing.first} is not sure` }[request.contact]], ["Told to keep it quiet", request.secret ? "Yes" : "No"]].flatMap(([k, v]) => { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; return [dt, dd]; }));
  $("told").hidden = !request.flags.length;
  $("told-title").textContent = `${pairing.first} also told the bank`;
  $("told-list").replaceChildren(...request.flags.map((id) => { const li = document.createElement("li"); li.textContent = `${QUESTIONS[id].ask} Yes.`; return li; }));
  $("call").textContent = `Call ${pairing.first} first, and ask`;
  $("questions").replaceChildren(...questionsFor(request).questions.map((q) => { const li = document.createElement("li"); li.textContent = q; return li; }));
  const decide = async (decision) => {
    const code = await decisionCode(pairing.secret, request, decision);
    $("code").textContent = spokenCode(code);
    $("code-title").textContent = decision === "approve" ? "You approved it" : "You stopped it";
    $("code-help").textContent = `Read these 8 digits to ${pairing.first}. They work only for ${dollars(request.cents)} to ${request.payee}.`;
    $("done").dataset.decision = decision;
    show("done");
  };
  $("approve").onclick = () => decide("approve");
  $("stop").onclick = () => decide("stop");
  $("back").onclick = () => show("look");
  show("look");
}

function start() {
  const params = new URLSearchParams(location.hash.slice(1));
  try {
    const paired = params.has("pair") ? pair(unpackLink(params.get("pair"))) : null;
    // The secret must not stay in the address bar or history.
    if (paired) history.replaceState(null, "", location.pathname + (params.has("ask") ? `#ask=${params.get("ask")}` : ""));
    if (params.has("ask")) {
      const request = cleanRequest(unpackLink(params.get("ask")));
      if (!request) throw new Error("bad request");
      const pairing = load().find((p) => p.from === request.from && p.bank === request.bank);
      if (!pairing) return show("unpaired");
      if (Date.now() > request.expires) return show("expired");
      return ask(request, pairing);
    }
    if (paired) {
      $("paired-text").textContent = `If ${paired.bank} ever holds a payment from ${paired.first}, you will get a link. Keep this phone's browser data, or pair again.`;
      return show("paired");
    }
    show("idle");
  } catch { show("broken"); }
}
addEventListener("hashchange", start);
start();

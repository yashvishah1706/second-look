import { App } from "./app.js";
import { Heard } from "./heard.js";
import { dollars } from "./shared/payment-code.js";
import { mountAssistant } from "./shared/assistant-mount.js";
import { CLAIMS, claimFrom, QUESTIONS } from "./shared/story.js";

// The assistant's changes in plain words. An argument not listed here still shows, by name.
const LABELS = { payeeName: "Pay to", account: "Account ending", amountDollars: "Amount", reason: "For", contact: "Who contacted whom", claimsToBe: "They say they are", toldSecret: "Told to keep it quiet", question: "Question", answer: "Your answer", customerWords: "Your words", claim: "They say they are", code: "Code" };
const CONTACT = { they_contacted_me: "They contacted you", i_contacted_them: "You contacted them", not_sure: "Not sure" };
const ANSWERS = { yes: "Yes", no: "No", not_sure: "Not sure" };
function inWords(key, value) {
  if (key === "amountDollars") return dollars(Math.round(value * 100));
  if (key === "toldSecret") return value ? "Yes" : "No";
  if (key === "contact") return CONTACT[value];
  if (key === "claimsToBe" || key === "claim") return CLAIMS[value];
  if (key === "question") return QUESTIONS[value].ask;
  if (key === "answer") return ANSWERS[value];
  return value;
}

if (typeof window !== "undefined") await mountAssistant({
  greeting: "Tell me who you want to pay and why. If something looks off, I'll hold the payment, look into it and check the story with the people it's about.",
  consentNote: ({ peerLabel }) => {
    const share = App.shared();
    if (peerLabel === "Larkline Mobile") return `Sent privately with it: ${share.carrier}`;
    if (peerLabel === "Alder County Tax Office") return `Sent privately with it: ${share.office}`;
    if (peerLabel === "Second Look") return `Sent privately with it: ${share.look}`;
    return "";
  },
  dialogs: {
    send_payment: { title: "Send this payment?", sentence: "Money leaves the account now and may be impossible to get back.", confirm: "Send the money", decline: "Don't send it" },
  },
  record: () => App.desk.record(),
  checkChange: (action, args) => (action === "note_answer" ? Heard.problem(args.customerWords, args.answer, App.desk.payment?.request.id) : ""),
  // The desk checks each answer's signature before it believes it.
  partnerAnswer: async (answers) => {
    if (!answers.line_answer && !answers.contact_answer && !answers.look_link) return "";
    const result = await App.desk.recordAnswers(answers);
    if (!result.ok) return `Bank record: ${result.reason}`;
    const open = App.desk.openChecks();
    return `Bank record: the payment is ${result.status}. ${result.message} Checks still open: ${open.join(", ") || "none"}.`;
  },
  changes: {
    start_payment: { title: "Put this payment on the page? No money moves yet." },
    note_answer: { title: "Add your answer to the case?" },
    note_claim: { title: "Note who they say they are?" },
    enter_code: { title: "Use this code for the payment?", ask: true },
    cancel_payment: { title: "Cancel the payment on the page?", ask: true },
  },
  changeDetails: (action, args) => {
    // Show what the bank will really use, also when it takes the claim from the customer's words.
    if (action === "start_payment") args = { ...args, claimsToBe: claimFrom(args.claimsToBe, args.contact, `${args.reason || ""}. ${Heard.messages().at(-1) || ""}`) };
    return Object.entries(args).map(([key, value]) => [LABELS[key] || key, inWords(key, value)]);
  },
  changeTarget: () => App.desk.payment?.request?.id,
  reviewDetails: (_action, args) => {
    const check = App.desk.checkSend(args.paymentId);
    if (!check.ok) return { refusal: check.reason };
    const { payee, account, cents, reason, from } = check.payment;
    return { From: from, To: `${payee}, account ending ${account}`, Amount: dollars(cents), For: reason || "No reason given" };
  },
});

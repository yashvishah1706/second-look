import { App } from "./app.js";
import { dollars } from "./shared/payment-code.js";
import { mountAssistant } from "./shared/assistant-mount.js";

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
  reviewDetails: (_action, args) => {
    const check = App.desk.checkSend(args.paymentId);
    if (!check.ok) return { refusal: check.reason };
    const { payee, account, cents, reason, from } = check.payment;
    return { From: from, To: `${payee}, account ending ${account}`, Amount: dollars(cents), For: reason || "No reason given" };
  },
});

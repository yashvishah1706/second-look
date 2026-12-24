// The bank's functions, as actions its agents may call. Each wraps the same desk the
// page's own buttons use.
import { App } from "./app.js";

const none = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  const desk = App.desk;
  actions.register({
    name: "get_bank_state", effect: "read", inputSchema: none, slyData: { writes: ["payment_request", "line_check"] },
    description: "Read the customer, balance, saved payees, the holding rules and the current payment with its next step. Changes nothing. Call it first in each turn: the customer can also use the page.",
    execute: () => ({ ...desk.state(), sly_data: desk.packets() }),
  });
  actions.register({
    name: "start_payment", effect: "write", slyData: { writes: ["payment_request", "line_check"] },
    description: "Put a payment on the page and weigh it with the bank's rules. Sends no money. Call it only when the customer asks to pay someone. First ask for anything missing: who, the last 4 digits of the account (saved payees need none), the amount, who contacted whom first, and whether anyone told them to keep it quiet. Never guess those last two.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["payeeName", "amountDollars", "contact", "toldSecret"],
      properties: {
        payeeName: { type: "string", maxLength: 80, description: "Who to pay, from the customer." },
        account: { type: "string", maxLength: 4, description: "Last 4 digits of the payee's account. Leave out for a saved payee." },
        amountDollars: { type: "number", minimum: 0, description: "Amount in dollars, such as 4800." },
        reason: { type: "string", maxLength: 200, description: "What it is for, in the customer's words." },
        contact: { type: "string", enum: ["they_contacted_me", "i_contacted_them", "not_sure"], description: "Who contacted whom first, as the customer said." },
        toldSecret: { type: "boolean", description: "True when anyone told the customer to keep it quiet." },
      },
    },
    execute: (args) => {
      const result = desk.startPayment(args);
      return result.ok ? { ...result, sly_data: desk.packets() } : result;
    },
  });
  actions.register({
    name: "record_answers", effect: "write", inputSchema: none, slyData: { reads: ["line_answer", "look_link"] },
    description: "Check and record what the phone company and Second Look sent back. Call it after phone_check and second_look_desk have answered, in a later step, never in the same reply. The bank's code reads their private answers itself. Returns the payment's status and next step.",
    execute: (_args, context) => desk.recordAnswers(context.slyData),
  });
  actions.register({
    name: "enter_code", effect: "write",
    description: "Enter the 8-digit code the trusted person read out. It works only for this exact payment. Five wrong codes close the payment, so never guess one.",
    inputSchema: { type: "object", additionalProperties: false, required: ["code"], properties: { code: { type: "string", maxLength: 12, description: "The 8 digits, from the customer." } } },
    execute: ({ code }) => desk.enterCode(code),
  });
  actions.register({
    name: "send_payment", effect: "irreversible",
    description: "Send the payment on the page. The browser asks the customer first. The bank refuses while the payment is held or stopped. Call website_get_bank_state in the same turn for the paymentId.",
    inputSchema: { type: "object", additionalProperties: false, required: ["paymentId"], properties: { paymentId: { type: "string", maxLength: 40, description: "The paymentId from website_get_bank_state in this turn." } } },
    execute: ({ paymentId }) => desk.sendPayment(paymentId),
  });
  actions.register({
    name: "cancel_payment", effect: "write", inputSchema: none,
    description: "Cancel the payment on the page. No money moves. Call it only when the customer asks.",
    execute: () => desk.cancelPayment(),
  });
}

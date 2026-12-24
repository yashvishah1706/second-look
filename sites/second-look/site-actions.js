import { questionsAction } from "./questions-action.js";
export function registerActions(actions) {
  actions.register(questionsAction);
  actions.register({
    name: "get_how_it_works", effect: "read", inputSchema: { type: "object", properties: {}, additionalProperties: false },
    description: "Read how Second Look works, what it stores, its limits and how a site adds it. Changes nothing.",
    execute: () => ({
      steps: ["A trusted person pairs their phone with the bank once, before any trouble.", "When the bank holds a payment, the payer sends them a link.", "They read the questions, talk to the payer, then press Approve or Stop.", "Their phone shows 8 digits. The payer types them at the bank."],
      whyACode: "The code works only for that exact amount, name and account.", stores: "Nothing on a server. The pairing stays on the trusted person's phone.",
      limits: ["It cannot tell whether a payment is a scam. A person decides.", "A trusted person can be fooled too."],
      forSites: "Any site can call prepare_second_look through this site's bridge. The README shows how.",
    }),
  });
}

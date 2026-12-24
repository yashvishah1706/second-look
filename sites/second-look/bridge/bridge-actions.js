// Second Look is a service for any site that holds payments, so both reads are open to
// every origin. Neither stores anything or reads anything about a person.
import { prepareLook } from "../look.js";
import { questionsAction } from "../questions-action.js";

export function registerActions(actions) {
  actions.register({
    name: "prepare_second_look", effect: "read", availability: "bridge", callerOrigins: ["*"], inputSchema: { type: "object", properties: {}, additionalProperties: false },
    slyData: { reads: ["payment_request"], writes: ["look_link"] },
    description: "Prepare a second look at the payment the bank is holding. Takes no arguments: the bank sends the payment privately, and gets the trusted person's link back privately.",
    execute: (_args, context) => prepareLook(context.slyData.payment_request, new URL("..", import.meta.url).href.replace(/\/$/, "")),
  });
  actions.register({ ...questionsAction, availability: "bridge", callerOrigins: ["*"] });
}

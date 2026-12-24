// What Larkline shares with other sites. The line check goes to one bank only. The help is
// public, so any site may use it.
import { HELP, recentMove } from "../lines.js";
const none = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  actions.register({
    name: "check_recent_move", effect: "read", availability: "bridge", callerOrigins: ["%%BANK%%"], inputSchema: none,
    slyData: { reads: ["line_check"], writes: ["line_answer"] },
    description: "Say whether the customer's number moved to a new SIM in the last 7 days. Takes no arguments: the bank sends the line privately. Returns yes or no, and sends the bank a signed copy privately.",
    execute: (_args, context) => recentMove(context.slyData.line_check),
  });
  actions.register({ name: "get_sim_help", effect: "read", availability: "bridge", callerOrigins: ["*"], inputSchema: none, description: "Read what a SIM swap is, its warning signs, what to do now and how to prevent it.", execute: () => HELP });
}

// What the office shares with other sites. The contact check goes to one bank only. The
// rules are public, so any site may use them.
import { checkContact, RULES } from "../records.js";
const none = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  actions.register({
    name: "check_contact", effect: "read", availability: "bridge", callerOrigins: ["%%BANK%%"], inputSchema: none,
    slyData: { reads: ["contact_check"], writes: ["contact_answer"] },
    description: "Say whether this office really contacted the bank's customer. Takes no arguments: the bank sends the reference privately. Returns yes or no, and sends the bank a signed copy privately.",
    execute: (_args, context) => checkContact(context.slyData.contact_check),
  });
  actions.register({ name: "get_contact_rules", effect: "read", availability: "bridge", callerOrigins: ["*"], inputSchema: none, description: "Read how this office contacts people, what it never does, and what to do after a suspicious call.", execute: () => RULES });
}

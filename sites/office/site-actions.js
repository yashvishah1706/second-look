import { demoRecords, RULES } from "./records.js";
const none = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  actions.register({ name: "get_contact_rules", effect: "read", inputSchema: none, description: "Read how this office contacts people, what it never does, and what to do after a suspicious call. Changes nothing. Call it before answering about calls, letters or demands for payment.", execute: () => RULES });
  actions.register({ name: "get_demo_records", effect: "read", inputSchema: none, description: "Read the two made-up demo taxpayers and the yes or no a bank would see for each. Changes nothing.", execute: () => ({ demo: "Made-up records.", records: demoRecords() }) });
}

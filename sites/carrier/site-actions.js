import { demoLines, HELP } from "./lines.js";
const none = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  actions.register({ name: "get_sim_help", effect: "read", inputSchema: none, description: "Read what a SIM swap is, its warning signs, what to do now and how to prevent it. Changes nothing. Call it before answering about SIM swaps or lost service.", execute: () => HELP });
  actions.register({ name: "get_demo_lines", effect: "read", inputSchema: none, description: "Read the two made-up demo lines: when each number last moved to a new SIM, and the yes or no a bank would see. Changes nothing.", execute: () => ({ demo: "Made-up lines.", lines: demoLines() }) });
}

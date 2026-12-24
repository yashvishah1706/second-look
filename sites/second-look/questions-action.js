import { questionsFor } from "./look.js";
export const questionsAction = {
  name: "get_scam_questions", effect: "read",
  description: "Get the questions a trusted person should ask before a payment goes out, matched by fixed rules to the story the payer was told. Changes nothing. Call it when someone describes a payment that worries them. Never say a payment is safe.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["reason"],
    properties: {
      reason: { type: "string", maxLength: 200, description: "The story the payer was told, without names, account numbers or phone numbers." },
      theyContactedFirst: { type: "boolean", description: "True when the other side made contact first." },
      toldSecret: { type: "boolean", description: "True when the payer was told to keep it quiet." },
    },
  },
  execute: ({ reason, theyContactedFirst, toldSecret }) => questionsFor({ reason, contact: theyContactedFirst ? "they_contacted_me" : "not_sure", secret: toldSecret === true }),
};

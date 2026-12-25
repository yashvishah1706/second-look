// Runs the partner checks from the page's own button, with no AI model. It uses the
// same bridges, the same private packets and the same checks as the assistant does.
import { ActionBridgeClient } from "./runtime/action-transport.js";

export const PARTNERS = {
  carrier: { label: "Larkline Mobile", origin: "%%CARRIER%%", action: "check_recent_move", packet: "line_check", answer: "line_answer" },
  office: { label: "Alder County Tax Office", origin: "%%OFFICE%%", action: "check_contact", packet: "contact_check", answer: "contact_answer" },
  look: { label: "Second Look", origin: "%%LOOK%%", action: "prepare_second_look", packet: "payment_request", answer: "look_link" },
};

export async function askPartner(partner, packets) {
  const client = new ActionBridgeClient(`${partner.origin}/bridge/action-bridge.html`, partner.label);
  try {
    await client.connect();
    const result = await client.request("execute", { name: partner.action, args: {}, requestId: crypto.randomUUID(), slyData: { [partner.packet]: packets[partner.packet] } });
    if (!result?.ok) throw new Error(result?.reason || `${partner.label} gave no answer.`);
    return { [partner.answer]: result.sly_data?.[partner.answer] };
  } finally { client.dispose(); }
}

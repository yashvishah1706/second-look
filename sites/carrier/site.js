import { demoLines } from "./lines.js";
import { mountAssistant } from "./shared/assistant-mount.js";
if (typeof window !== "undefined") {
  const body = document.querySelector("#lines");
  for (const line of demoLines()) {
    const row = document.createElement("tr");
    for (const value of [`Ending ${line.ending}`, line.daysAgo === 1 ? "Yesterday" : `${line.daysAgo} days ago`, line.partnerSees]) {
      const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
    }
    row.lastChild.className = line.partnerSees === "Yes" ? "yes" : "no";
    body.append(row);
  }
  await mountAssistant({ greeting: "Ask me what a SIM swap is, what to do if your phone loses service, or what a bank can learn from us." });
}

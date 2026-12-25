import { demoRecords } from "./records.js";
import { mountAssistant } from "./shared/assistant-mount.js";
if (typeof window !== "undefined") {
  for (const { reference, record, bankSees } of demoRecords()) {
    const row = document.createElement("tr");
    for (const value of [reference, record, bankSees]) { const cell = document.createElement("td"); cell.textContent = value; row.append(cell); }
    row.lastChild.className = bankSees.toLowerCase();
    document.querySelector("#records").append(row);
  }
  await mountAssistant({ greeting: "Did someone call and say they were us? Tell me what they said, and I'll tell you how we really contact people." });
}

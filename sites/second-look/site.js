import { questionsFor } from "./look.js";
import { mountAssistant } from "./shared/assistant-mount.js";
if (typeof window !== "undefined") {
  const form = document.querySelector("#try"), out = document.querySelector("#try-result");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const result = questionsFor({ reason: String(data.get("reason")), secret: data.get("secret") === "on" });
    const title = document.createElement("h3"); title.textContent = result.story;
    const list = document.createElement("ul");
    for (const text of result.questions) { const li = document.createElement("li"); li.textContent = text; list.append(li); }
    out.replaceChildren(title, list);
  });
  await mountAssistant({ greeting: "Tell me about a payment that worries you, without names or account numbers. I'll give you the questions to ask before the money goes." });
}

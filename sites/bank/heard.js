// What the customer really typed in the chat. An answer goes in the case only with the
// customer's own words, so a model cannot make one up.
const plain = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export class Heard {
  /** The payment the chat started, and how many messages the customer had sent by then. */
  static start = { id: "", count: 0 };

  static messages() {
    return [...document.querySelectorAll("#ns-msgs .ns-msg.user")].map((message) => message.textContent);
  }

  static paymentStarted(id) {
    Heard.start = { id, count: Heard.messages().length };
  }

  /**
   * Check an answer against the customer's messages.
   *
   * :param words: The words the model says the customer used.
   * :param answer: yes, no or not_sure. Only a yes, which adds caution, may come from the
   *   message that asked for the payment. The others need a later message.
   * :param paymentId: The payment on the page.
   * :param messages: The customer's messages, oldest first.
   * :return: Why the answer cannot be recorded, or "".
   */
  static problem(words, answer, paymentId, messages = Heard.messages()) {
    const quote = ` ${plain(words)} `;
    const said = (list) => quote.trim() && list.some((message) => ` ${plain(message)} `.includes(quote));
    if (!said(messages)) return "Nothing was recorded. Those are not the customer's words. Leave the question open and ask it.";
    const from = Heard.start.id === paymentId ? Heard.start.count : 0;
    if (answer !== "yes" && !said(messages.slice(from))) return "Nothing was recorded. The customer has not answered this yet. Leave the question open and ask it.";
    return "";
  }
}

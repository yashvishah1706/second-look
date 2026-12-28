// Mounts the assistant in a page. Adapted from the agentic-web example sites (Apache 2.0):
// the greeting, the dialogs and their details are now set by each site.
import { ChatFollow } from "./chat-follow.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor. Before each other change, it shows a card
 * in the chat.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = "";

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings.
   */
  static DIALOGS = {};

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("../", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("../runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      if (AssistantMount.partnerAnswer) AssistantMount.watchPartners(booted.engine);
      if (AssistantMount.record) AssistantMount.addRecord(booted.engine);
      // The chat grows with the page, so the page scrolls to show new messages.
      ChatFollow.start(document.querySelector("#agent-app"));
      const needsKey = AssistantMount.needsKey(booted.engine);
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else if (own && Object.hasOwn(AssistantMount.CHANGES, items[0].action)) {
      confirmed = await AssistantMount.reviewChange(items[0]);
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * The words for each change on this page that can be shown as a card in the chat: title,
   * and ask: true for one that asks every time.
   */
  static CHANGES = {};

  /**
   * Set by a site that uses partners' private answers. It gets them as soon as they
   * arrive and returns one line on what they changed.
   */
  static partnerAnswer = null;

  /**
   * Hand each partner's private answer to the page's own code when it arrives, without
   * waiting for a model to do it. The visitor already agreed to contact that partner. The
   * line the page returns is added to the partner's reply, so the agents know the result.
   */
  static watchPartners(engine) {
    const resolve = engine.resolveRemote.bind(engine);
    engine.resolveRemote = async (...args) => {
      const session = await resolve(...args);
      const invoke = session.invoke.bind(session);
      session.invoke = async (...call) => {
        const answer = await invoke(...call);
        const note = await AssistantMount.partnerAnswer(answer.slyData || {});
        if (!note) return answer;
        const { result } = answer;
        return { ...answer, result: typeof result === "string" ? `${result}\n${note}` : { ...result, text: `${result?.text || ""}\n${note}` } };
      };
      return session;
    };
  }

  /** Set by a site that keeps its own record: returns { key, text, final } in plain words. */
  static record = null;

  /**
   * Put the page's own record in the chat whenever a message changed it. A model can
   * misreport a check, so the facts come from code: first, above the model's words, and
   * alone once the matter is settled. The chat history gets the same text, so the next
   * message starts from the facts too.
   */
  static addRecord(engine) {
    const run = engine.runTurn.bind(engine);
    engine.runTurn = async (...args) => {
      const before = AssistantMount.record().key;
      let result;
      try {
        result = await run(...args);
      } catch (error) {
        const now = AssistantMount.record();
        if (now.key !== before && now.text && error?.name !== "AbortError") throw new Error(`${error.message}\n\n${now.text.replaceAll("**", "")}`);
        throw error;
      }
      const now = AssistantMount.record();
      if (now.key === before || !now.text) return result;
      result.text = now.final ? now.text : `${now.text}\n\n${result.text}`;
      if (now.final) result.presentation = null;
      const last = engine.history.at(-1);
      if (last?.role === "assistant") last.content = result.text;
      return result;
    };
  }

  /** Return a reason when a change must not even be offered, such as made-up words. */
  static checkChange = () => "";

  /** Readable details of one change, as [label, value] pairs. Each site sets its own. */
  static changeDetails = (_action, args) => Object.entries(args);

  /** What the change applies to. If it differs after the visitor answers, nothing runs. */
  static changeTarget = () => null;

  /** True once the visitor chose to stop being asked about small changes on this visit. */
  static changesAllowed = false;

  /**
   * Show a change in the chat before it happens: which site, what it does and every detail.
   * The visitor allows it, unless they already allowed small changes for this visit. Even
   * then the card is added first.
   *
   * :param item: The change, with action, origin and arguments.
   * :return: True when it may run.
   * :raises Error: When the page moved on to something else while the card waited.
   */
  static async reviewChange(item) {
    const words = AssistantMount.CHANGES[item.action];
    const problem = AssistantMount.checkChange(item.action, item.arguments);
    if (problem) throw new Error(problem);
    const target = AssistantMount.changeTarget();
    const make = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });
    const card = make("div", "ns-msg bot ns-consent site-change", "");
    card.append(make("div", "ns-consent-title", words.title), make("div", "ns-consent-sub", `On this page, ${new URL(item.origin).host}`));
    const details = AssistantMount.changeDetails(item.action, item.arguments);
    if (details.length) {
      const list = document.createElement("dl");
      for (const [label, value] of details) list.append(make("dt", "", label), make("dd", "", String(value)));
      card.append(list);
      // The exact call too, so nothing is lost in the plain words.
      const exact = document.createElement("details");
      exact.append(make("summary", "", "Technical details"), make("pre", "", `${item.action} on ${item.origin}\n${JSON.stringify(item.arguments, null, 2)}`));
      card.append(exact);
    }
    const done = (allowed, text) => make("div", "ns-consent-done", `${allowed ? "✓" : "✕"} ${text}`);
    const messages = document.querySelector("#ns-msgs");
    if (AssistantMount.changesAllowed && !words.ask) {
      card.append(done(true, "Allowed for this visit"));
      messages.append(card);
      return true;
    }
    const buttons = make("div", "ns-consent-actions", "");
    const answer = new Promise((resolve) => {
      const choices = [["allow", "Allow"], ...(words.ask ? [] : [["always", "Always allow small changes"]]), ["decline", "Don't allow"]];
      for (const [value, label] of choices) {
        const button = make("button", value === "decline" ? "ghost" : "", label);
        button.type = "button";
        button.dataset.change = value;
        button.addEventListener("click", () => resolve(value), { once: true });
        buttons.append(button);
      }
    });
    card.append(buttons);
    messages.append(card);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    if (decision !== "decline" && AssistantMount.changeTarget() !== target) {
      buttons.replaceWith(done(false, "Not done: the payment on the page changed"));
      throw new Error("Nothing ran. The payment on the page changed while the customer was deciding. Read the page again.");
    }
    if (decision === "always") AssistantMount.changesAllowed = true;
    buttons.replaceWith(done(decision !== "decline", { allow: "Allowed", always: "Allowed for this visit", decline: "Not allowed" }[decision]));
    return decision !== "decline";
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   declines the call when this returns anything else.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.addConsentNote(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /** What travels privately beside the question, in plain words. Each site sets its own. */
  static consentNote = () => "";

  /** The runtime's card shows only the question, so add the private details to it. */
  static addConsentNote(info) {
    const text = AssistantMount.consentNote(info);
    const card = [...document.querySelectorAll("#ns-msgs .ns-consent")].at(-1);
    const buttons = card?.querySelector(".ns-consent-actions");
    if (!text || !buttons) return;
    const note = document.createElement("p");
    note.className = "consent-note";
    note.textContent = text;
    buttons.before(note);
  }

  /** Readable details of one irreversible action. Each site sets its own. */
  static reviewDetails = () => ({});

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

/** Set this site's words, then boot the assistant. */
export async function mountAssistant({ greeting, dialogs = {}, reviewDetails, consentNote, changes = {}, changeDetails, changeTarget, checkChange, partnerAnswer = null, record = null }) {
  AssistantMount.GREETING = greeting;
  AssistantMount.DIALOGS = dialogs;
  AssistantMount.CHANGES = changes;
  AssistantMount.partnerAnswer = partnerAnswer;
  AssistantMount.record = record;
  if (checkChange) AssistantMount.checkChange = checkChange;
  if (changeDetails) AssistantMount.changeDetails = changeDetails;
  if (changeTarget) AssistantMount.changeTarget = changeTarget;
  if (consentNote) AssistantMount.consentNote = consentNote;
  if (reviewDetails) AssistantMount.reviewDetails = reviewDetails;
  return AssistantMount.start();
}

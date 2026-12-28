// openrouter-options.js — faster, steadier free models on OpenRouter.
// Added by Second Look. See README.md in this folder.
//
// A message has 90 seconds and takes a dozen model calls, so each call has to be quick.
// Free models are also often busy. For the models listed here, and only on OpenRouter,
// a request turns long reasoning off and names the others as fallbacks.

/** The free models this site uses, fastest first. Each one can call tools. */
export const FREE_MODELS = [
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-31b-it:free",
];

/**
 * Extra request fields for one model call. A model the visitor picked that is not in the
 * list gets none, so their choice runs as they expect.
 *
 * :param host: The model router's host.
 * :param model: The model the call names.
 * :return: Fields to add to the request body.
 */
export function openRouterOptions(host, model) {
  if (host !== "openrouter.ai" || !FREE_MODELS.includes(model)) return {};
  return {
    models: [model, ...FREE_MODELS.filter((other) => other !== model)],
    reasoning: { enabled: false },
  };
}

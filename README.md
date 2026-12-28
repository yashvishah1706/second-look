# Second Look

**A worrying payment waits until someone you trust has looked at it.**

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

Scammers rush people and tell them to keep quiet. Second Look adds a pause and a second person, before the money leaves. Four websites, each with its own agents, work together in the visitor's browser:

| Site | Job |
| --- | --- |
| **Fernhill Savings** (made-up bank) | Weighs each payment with fixed rules and holds the worrying ones |
| **Larkline Mobile** (made-up phone company) | Answers one question with a signed yes or no: did this number move to a new SIM in the last 7 days? |
| **Alder County Tax Office** (made-up office) | Answers one question with a signed yes or no: did you really contact this person? |
| **Second Look** | Shows the payment to a trusted person, who says approve or stop |

## Try it

Needs Node.js 22 or newer.

```shell
npm start
```

Open http://127.0.0.1:8080. These paths need no AI key:

- **A caller says Ruth owes tax.** Choose **Review the payment**, **Run the checks** and **Ask them**. The tax office says it never contacted her, and the payment stops.
- **A caller says her grandson is in jail.** No office can check that story, so the bank turns to family. Answer the questions, run the checks, open Maya's phone in a new tab, decide, and type her 8 digits at the bank.

To use the assistant, open **AI model settings** and choose **Connect with OpenRouter**. It uses a free model, which has a daily limit. One investigated payment takes about a dozen model requests or more.

## The agents

| Agent | Job | What it cannot do |
| --- | --- | --- |
| Bank assistant | Talks with the customer and starts payments | Release a held payment |
| **Detective** | Reads the case, chooses which sites to ask, records what the customer says and picks the next question | Start, approve or send a payment: it has no such tool |
| Phone, tax office and Second Look desks | Each asks one partner site one question | Pass on anything but its own named field |
| One agent on each partner site | Answers for that site | See the payment, except at Second Look |

The detective works in steps. It asks the sites that can test the caller's story, and brings in the trusted person only when those have not settled it. The page checks and records each site's signed answer itself, so a result counts even if the AI stops early.

## What makes it safe

- **Rules decide, not the AI.** `sites/bank/rules.js` holds and releases payments. The model can start a payment and explain it. It cannot release one.
- **Investigating only adds caution.** A worrying answer adds points and cannot be taken back. A new warning cancels an earlier approval, because the trusted person had not seen it.
- **The AI cannot change an answer.** The phone company and the tax office sign their answers, which travel as private data (`sly_data`) that no model sees. The bank checks each signature. A test has the agents lie about both, and the payments still stop.
- **Each site gets only what it needs.** The phone company and the tax office never see the payment. Second Look never sees the balance.
- **The code fits one payment.** The trusted person's phone turns their answer and the exact payment into 8 digits (HMAC-SHA256). Change the amount, account, name, story or answers, and the code fails. Five wrong codes close the payment.
- **No server.** The pairing secret is made at random and stays on the two devices.
- **The facts come from code.** The bank writes what was checked and what it found. The AI's words come after, or not at all once a payment is stopped.
- **No made-up answers.** An answer goes in the case only with words the customer really typed.
- **Every change is shown first.** Before the assistant changes anything on the page, a card shows what and where. You can allow small changes for the visit. Using a code, cancelling and sending always ask.
- **A partner cannot pass you on.** If a partner site redirects to another address, the request stops.
- **You see what is shared.** Each consent card lists the private details that go with the question.

## Add Second Look to your site

Any site may call the `second_look` network's `prepare_second_look` action. It stores nothing.

1. Copy `shared/payment-code.js` and `shared/story.js`. Make a secret with `newSecret()` and show the trusted person a pairing link once: `<second look>/person.html#pair=` plus `packLink({v: 1, secret, from, first, person, bank})`.
2. When you hold a payment, build a request with the fields `cleanRequest()` lists. Pass it as `payment_request` in `sly_data`, and read `look_link` back.
3. Check that the link holds your own request, then show it.
4. Pass the typed code to `readCode(secret, request, code)`. It returns `approve`, `stop` or `null`.

`sites/bank/desk.js` and `sites/bank/partners.js` do all of this. `get_scam_questions` is also open to any site.

## Limits

- The bank, the phone company, the tax office, the people and the money are made up. No real accounts or phone numbers are used.
- Second Look cannot tell whether a payment is a scam. A person decides, and a person can be fooled.
- The demo has no server, so the bank keeps its pairing secret in the customer's browser and the two offices' demo signing keys are in public code. Someone who controls that browser, or uses those keys, could forge an approval or an answer. Real ones must keep these on their own servers.
- Anyone who scans the pairing code can answer. A real bank should set up pairing in person, or wait a day before a new pairing counts.
- With a real free model (Nemotron 3.5 Lightning, December 28, 2026), the detective asked the tax office and the payment stopped in about 13 seconds. The model also reported a check no one had made and filled in answers the customer never gave. So the page now writes the record of the checks itself, and an answer needs the customer's own words. How often a real model chooses the best check has not been measured.
- The rule limits, such as $1,000, are examples and were not tuned on real fraud data.

## Tests

```shell
npm test                              # 21 tests of the rules, codes and signatures
npm install && npm run test:browser   # 12 stories in Chrome, with a script as the AI model
```

All four sites also pass the challenge's own check, `conformance/check_site.mjs`, run locally with a scripted model.

## Put it online

`render.yaml` hosts all four as static sites. On Render, choose **New**, then **Blueprint**, and pick this repository. If a site gets a different address, write the real one in `sites.config.json` and push again: the sites need each other's exact address.

Apache 2.0. See [NOTICE](NOTICE) for the parts by others.

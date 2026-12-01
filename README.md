# CPEXA

The CPEXA website for purchasing and commercial card professionals. It includes the public pages, the Houston workshop, membership, resources, and Ask CPEXA. Payment stays a preview. Accounts save a name and email only after the host has Supabase Auth configured. Ask CPEXA answers from the approved FAQ file when the server has an OpenAI key.

## Run locally

```bash
npm start
```

Open http://127.0.0.1:3921/

Main pages:

- `/` home, with the homepage card motion in the hero
- `/about`
- `/consulting`
- `/training`
- `/membership`
- `/events`
- `/events/houston-workshop`
- `/resources`
- `/ask`
- `/contact`
- `/privacy`
- `/terms`

The Houston workshop page is the registration step until CPEXA confirms a booking link. The page names the workshop and the date February 17, 2027. It does not invent a venue, price, or ticket link. Back to Events returns to the list you were on, including the selected tab and scroll position. Resource search and filters work the same way when you return from an article.

Membership uses Explore membership. Enrollment is not open. An account does not take payment or start a membership. The membership page includes one public article marked Sample.

## Accounts

`/join`, `/sign-in`, and `/reset-password` post to `POST /api/account`. Creating an account stores a name and email with Supabase Auth. It does not start a membership, open member content, or take payment. Member pages stay samples.

The live site reads `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the Vercel project `cpexa/cpexa-website`. On November 30, 2026 a session check there returned connected. The site accepts only a `https://<ref>.supabase.co` project URL. The keys stay in Vercel and are not stored in this repo. If either value is missing, the forms save nothing and send nothing.

Production updates when `main` is pushed to GitHub `Cpexa2026/Cpexa-website`. That is the repository Vercel builds. A push only to this Origin repository does not deploy.

Password reset mail is sent by Supabase. The reset link returns to `/reset-password` on the host that sent the request. In Supabase, allow `https://cpexa-website.vercel.app/reset-password`. Inquiry mail is still not sent from this site.

## Build

```bash
npm run build
```

That prepares a Vercel build of the same site. It does not publish it.

## Ask CPEXA

Ask CPEXA answers from `faqs.json`. That file holds the approved Phase 1 and Phase 2 public answers. Internal notes from those documents are not included. A question that does not match one of those answers is not sent to OpenAI. The chat tells the visitor it is outside the published answers and, when `CPEXA_PERSON_EMAIL` is set, gives a link that opens their email to that person with the question filled in. Add a published question and answer in `faqs.json`, then deploy again. The page sends each question to `POST /api/ask`. The OpenAI key stays on the server.

In the same Vercel project, set `CPEXA_PERSON_EMAIL` to the mailbox a visitor should use for a person. The live site uses `rondadj@cpexa.com`. Until that value is set, an out-of-scope question points to the contact page.

In the Vercel project owned by webdev@cpexa.com, set `OPENAI_API_KEY`. The server uses `gpt-4o-mini` unless `OPENAI_MODEL` is `gpt-4.1-mini`, `gpt-4.1-nano`, or `gpt-5-mini`. Without the key, the same FAQ answers are returned directly.

Questions from another site are refused. Each browser gets 8 questions an hour and 20 a day, with a few seconds between them. An instance stops calling OpenAI after 40 model replies in an hour and serves the FAQ text instead. Set a monthly budget on the OpenAI account as well. That budget is the hard stop if a bot farm gets past the site limits.

# CPEXA

The CPEXA website for purchasing and commercial card professionals. It includes the public pages, the Houston workshop, membership, resources, and Ask CPEXA. When Stripe is configured, a signed-in person can continue to Checkout. Accounts save a name and email only after the host has Supabase Auth configured. Ask CPEXA answers from the approved FAQ file when the server has an OpenAI key.

## Run locally

```bash
npm start
```

Open http://127.0.0.1:3921/

The hero canvas is the only looping motion. Opening any page, including a direct visit, plays the arrival once. Opening a dialog, changing an event list, and scrolling to a homepage section each play once. A link or button lifts when the pointer is over it, including when the page scrolls under a still pointer. Section rows on every page use the same hover as the homepage: the row rises, the heading turns gold, and the link letters spread slightly. A published layout uses the same arrival and the same lift. A browser that asks for reduced motion keeps those still.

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

The Houston workshop page is the registration step. Its date comes from the published Ticket Tailor event whose name includes Houston. Back to Events returns to the list you were on, including the selected tab and scroll position. Resource search and filters work the same way when you return from an article.

`GET /api/events` reads the published events in the Ticket Tailor box office. The API key is the only Ticket Tailor value the site needs. A new event shows up after it is published there. No event number is stored in Vercel.

The Houston page uses the published event whose name includes Houston, and it shows that event's name and date. Ticket Tailor marks each event in person or online. Register on Ticket Tailor appears only when that event's checkout URL is on `tickettailor.com`. An online event also links to its virtual streaming page on this site. Every other current published event is added to the events list and gets its own page. Drafts stay off the list. A past in-person event stays off the list. A past online event is listed for members in the video gallery so they can open the rewatch page. The pages still leave venue, price, agenda, and speakers off. The same response can say Cloudflare Stream is connected, or that a broadcast input is live. It never returns a playback URL, and these pages do not play video. A ticket does not unlock protected viewing. An active membership is required for the streaming page and the gallery.

Create events in Ticket Tailor and publish the ones that should appear. In the Ticket Tailor box office, connect payments to the CPEXA Stripe account. In the Vercel project `cpexa/cpexa-website`, set `TICKETTAILOR_API_KEY` for Production, then redeploy once. On December 1, 2026 the live site reached Ticket Tailor with that key. Later events use that same key.

For the broadcast line, create a Cloudflare API token that can read Stream, and set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_STREAM_TOKEN` in the same Vercel project, then redeploy. On December 1, 2026 the live site reached Cloudflare Stream. The online-viewing line can say Stream is connected. The route only lists live inputs. It does not create one, and it does not return a playback URL. The video gallery at `/members/recordings` shows past online events for members as a collage in date order. Choosing one opens that recording in a dialog. The dialog does not play a video.

Membership uses Explore membership. Creating an account does not take payment or start a membership. When Stripe is configured, a signed-in person can continue from the membership page to Stripe Checkout. The page does not publish a first-year or renewal price until CPEXA approves the figures. Checkout still charges the price already configured. Member pages stay samples until Stripe reports an active subscription. The membership page links to the published program-value article.

## Accounts

`/join`, `/sign-in`, and `/reset-password` post to `POST /api/account`. Creating an account stores a name and email with Supabase Auth. It does not start a membership, open member content, or take payment. Member pages stay samples.

The live site reads `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the Vercel project `cpexa/cpexa-website`. On November 30, 2026 a session check there returned connected. The site accepts only a `https://<ref>.supabase.co` project URL. The keys stay in Vercel and are not stored in this repo. If either value is missing, the forms save nothing and send nothing.

`/staff` stays closed until the signed-in email is listed in `STAFF_ACCESS` or saved as a staff row. An owner creates a staff account from the Staff section. The site stores the role and emails that person a link to set a password. They sign in on this site. The Supabase dashboard is not part of that step. Removing the person takes away staff access and leaves the sign-in in place. The host value is a comma-separated list such as `owner:one@example.com,editor:two@example.com,reviewer:three@example.com`. The roles are Owner Administrator, Content and Events Editor, and Expert and Research Reviewer. A membership does not grant a role. Set the host value, then redeploy so the build can copy it. A session check reports `staffGate` as `ready` when at least one assignment was copied. It does not report the addresses. An owner can add further staff, and the page can publish page text, resources, recording notes, and approved answers, after `SUPABASE_SERVICE_ROLE_KEY` is set and `supabase/staff.sql` has been run in the Supabase project. The service key stays in Vercel. The table has no public access policy, so the anon key cannot read or write it.

`/admin/pages` is the marketing page editor for an owner or an editor. A draft is stored apart from the published page, so saving a draft leaves the live page as it was. Publish writes the page, its address, and its search text in one update. Visitors open a published page at `/{slug}`. A draft that has never been published answers 404. The table is `supabase/marketing-pages.sql`. Anonymous clients can select the published columns of a published row and cannot select draft columns. The service role stays on the server. Publishing a page does not need a new Git commit.

Production updates when `main` is pushed to GitHub `Cpexa2026/Cpexa-website`. That is the repository Vercel builds. A push only to this Origin repository does not deploy.

Password reset mail is sent by Supabase. The reset link returns to `/reset-password` on the host that sent the request. In Supabase, allow `https://cpexa-website.vercel.app/reset-password`.

The contact form sends consulting, training, workshop-interest, and general notes to info@cpexa.com. A human-assistance note, including Bring in a CPEXA expert, goes to myexpert@cpexa.com. `POST /api/contact` sends the note through Resend and does not keep a copy. The form stays on the page and does not open the visitor's email app. Two addresses are required, and Final QA records both: `RESEND_FROM` is the verified sender the message comes from, and rondadj@cpexa.com is the mailbox where the notes arrive. `RESEND_API_KEY` and `RESEND_FROM` were reported set in Vercel on December 1, 2026. The build copies them on the next deploy.

## Payments

`POST /api/billing` opens Stripe Checkout for the signed-in account. New checkouts charge the approved schedule: $240 for a new member through December 31, 2027, $399 for a standard first year after that or after a lapse, then $299 at renewal. Checkout shows the amount before payment. Existing subscriptions are not moved to the new renewal price by this site. The success page does not grant membership by itself. The site reads an active subscription from Stripe for that account email.

Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, and `STRIPE_COUPON_ID` in the Vercel project, then redeploy so the build can copy them. Add a webhook endpoint at `https://cpexa-website.vercel.app/api/stripe-webhook` for `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`. Put its signing secret in `STRIPE_WEBHOOK_SECRET` and redeploy. Until that secret is set, checkout can still open and an active subscription still counts, but Stripe cannot notify the site.

The Customer Portal default redirect link is `https://cpexa-website.vercel.app/membership` until the production domain is added. `REL-01` in `STATUS.md` is the reminder to change it.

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

`node launch-questions.test.cjs` asks the first 30 approved questions in `faqs.json`. Each one must come back with that published answer and its source. A question outside those answers is handed off and is not sent to the model.

## Member viewing, conversations, and staff checks

Run `supabase/member-scope.sql` in the Supabase SQL editor before profile choices, saved conversations, the study archive, or page counts can be stored. The service role is the only writer. Anonymous and signed-in clients have no grants on those tables.

An active membership opens event viewing. A ticket does not. The server mints a viewing link that expires in two hours and returns only an `https://iframe.videodelivery.net/` address. Hiding the gallery row stops new links. When staff open the gallery, finished Cloudflare recordings are added once with a title, date, description, thumbnail, and length. Staff can hide a recording and publish it again.

A member who turns on saved history can reopen that thread on another device, or delete those saved conversations from the saved-conversations page. Turning off saved history means the next answer is not stored. Staff study is a separate choice. A conversation approved for study is written to the client Dropbox when the answer is saved, as `/cpexa-study/<reference>.txt` and `/cpexa-study/<reference>.json`. A daily pass at 7:00 AM Central retries anything still waiting and sends a conversation that has been idle for 24 hours. The files use the reference number. The email stays in `member_archives` and is not placed in either file. Set `DROPBOX_ACCESS_TOKEN` in Vercel and redeploy. If Dropbox is down, the chat continues and the archive can be sent again. A duplicate upload is treated as already archived.

A human-assistance note emails rondadj@cpexa.com and includes a reference such as `CPEXA-XXXX`. Staff reply by email. The site does not open a case desk.

Page counts are a path and a day total. Owners see them on the staff overview. When `RESEND_API_KEY` and `RESEND_FROM` are both set, an owner confirms a code emailed to the owner address before the staff page opens. Password reset mail stays on Supabase.

The structured staff editor is the place for routine page text, resources, and events. The page designer at `/admin/pages` can replace a current page until Restore. Publishing Contact, Events, or Ask from that designer replaces the form, the event list, or the question tool.

CPEXA supplies the remaining resources, the Houston venue and agenda, and the counsel-written Privacy and Terms. The site does not invent those.

## Accessibility check

The custom screens were checked against the signed list: keyboard navigation, a visible keyboard focus indicator, labeled forms, useful error messages, heading structure, image descriptions, and readable text contrast and resizing. This is a task list. It is not a certification, and it does not include captions, document remediation, audio description, or a formal audit.

A “Skip to content” link is the first control. Keyboard focus shows an orange outline. The page title is focused after a route change so a screen reader announces it, and that heading is not a control. Form fields on the contact, membership, and question screens have visible labels, and required fields explain what is missing. The two logos are named by their home links. The resource photograph uses the resource title. Small labels that fell under the readable-contrast target were darkened. At a 200% page scale the contact form stays inside the page width.

Stripe Checkout, Ticket Tailor, and the Cloudflare player are third-party screens. Captions and transcripts are supplied by CPEXA.

## Backup restore

`node backup-restore.test.cjs` demonstrates the included restore on an empty local database. It applies `supabase/staff.sql`, `supabase/marketing-pages.sql`, and `supabase/member-scope.sql`, writes one sample workspace row and one sample page count, exports those custom tables, drops the database, applies the same SQL again, and restores the export. The sample row, the page count, and the `site-media` bucket come back. The export contains no email address. The database is removed at the end. This check does not connect to the live Supabase project.

The website source is the GitHub history of `Cpexa2026/Cpexa-website`. A source restore checks out a commit and deploys that commit. The custom-table export covers `staff_workspace`, `marketing_pages`, `member_preferences`, `member_threads`, `member_archives`, and `page_views`. Stripe customers, Ticket Tailor events, Cloudflare recordings, Dropbox study files, and the Vercel environment values stay in those accounts. The Dropbox study folder is not a backup of the website.

Ongoing copies need a person CPEXA names and a place CPEXA keeps the export. The optional separate backup service is not part of this demonstration. Supabase keeps the recovery copies included in the plan CPEXA chose, and that plan sets the provider limit. The demonstration checks the documented steps. It does not promise that every past change can be recovered.

Backup operator and frequency: CPEXA names the operator. Until then, Studio Thirty can repeat this demonstration. The website source is copied on every push to GitHub.

## Security and reliability

Checked against the live site at 9:19 AM CST on December 3, 2026. `http://www.cpexa.com` redirects to `https://www.cpexa.com`. The response includes strict transport security and nosniff. The public page does not contain the service keys. Those keys stay in the Vercel project. The sign-in cookie is HttpOnly and SameSite=Lax, and it is marked Secure on HTTPS.

Staff access is three roles. An owner can open the overview, content, events, resources, gallery, members, inquiries, and staff sections. An editor can open the overview, content, events, resources, and gallery. A reviewer can open the overview and inquiries. A membership does not grant staff access. When website email is connected, an owner also confirms a six-digit code sent to the owner address. The code expires in ten minutes. The confirmation lasts twelve hours. Member sign-in and password reset stay on Supabase.

Software updates are applied in the source repository and go live when that commit is pushed to `Cpexa2026/Cpexa-website` main. There is no separate vulnerability scanner in this repository. After handoff, the named operator reviews available software-security notices. The optional maintenance plan adds a weekly check and a monthly report only if CPEXA selects it.

The contact form rejects a filled honeypot, requires the visitor's consent, and pauses after five notes an hour from one address or forty notes an hour in total. Ask CPEXA uses a proof of work and pauses after eight questions an hour in one browser, twenty a day, twelve an hour from one address, or forty an hour on the server. A question with a card number or a password is handed to a person and is not stored.

Backups and the restore check are described above. Monitoring of failed archives, deletion, updates, storage, and recovery copies belongs to the operator CPEXA names. This site does not run continuous monitoring.

Proposed retention, for CPEXA to approve before it is applied: saved conversations for 90 days, study archives for 180 days, and page-count rows for 30 days. A member can already delete that account's saved conversations and the matching Dropbox files. Automatic deletion is not running. Provider recovery copies follow each provider's own plan.

Hosting and third parties, for CPEXA approval:

| Record | Where it lives | What leaves CPEXA's site |
| --- | --- | --- |
| Website | Vercel, served from the Washington, D.C. region (`iad1`) on this check | The public pages |
| Accounts, staff records, saved conversations, page counts | The CPEXA Supabase project. The region is the one selected in that project | Sign-in and the service-role writes from the server |
| Payments | Stripe | Checkout and the billing page |
| Contact mail and the owner code | Resend, to rondadj@cpexa.com or the owner address | The note or the code |
| Event checkout | Ticket Tailor | The published event list and checkout |
| Video | Cloudflare Stream | A two-hour member viewing link |
| Study archive | The client Dropbox app folder | The transcript and the JSON file, without the email |
| Approved answers | OpenAI, only when the key is set and the question matches a published answer | The question and recent saved messages for that thread |
| Staff email | Microsoft 365 at cpexa.com | Nothing from the website host |

The separate hosted test database is the optional Supabase project. This work was checked in a local environment, then released by pushing `main`. A rollback is a push of the previous commit, which returns the previous Vercel deployment. A suspected unauthorized access is reported to the other party without delay, with the known facts, and the available evidence is kept. CPEXA handles member notices. Warranty acknowledgement is within one business day. That is an acknowledgement, and the restore check does not set a maximum recovery time.

Security and incident contact: CPEXA names this person.
Archive and deletion operator: CPEXA names this person.
Approved retention record: waiting on CPEXA approval of the 90, 180, and 30 day proposal.

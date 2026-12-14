# CPEXA status ledger

Updated December 1, 2026. Status is technical readiness in this repository. It is not design approval, financial clearance, or permission to launch.

Source of truth: `site.html` plus `hero-motion.mjs`, served by `node dev.cjs` (`npm start`). `npm run build` only prepares a Vercel output. It does not deploy. Production updates when `main` is pushed to GitHub `Cpexa2026/Cpexa-website`. Vercel project `cpexa/cpexa-website` builds that branch to `https://cpexa-website.vercel.app`. This Origin repository reviews the same history, and its `main` should match that GitHub `main`. There is no database migration, payment provider, or mailbox in this repo. Ask CPEXA can call OpenAI only when the host sets `OPENAI_API_KEY`. Accounts can call Supabase Auth only when the host sets `SUPABASE_URL` and `SUPABASE_ANON_KEY`. Those values are not stored here.

| ID | Status | Evidence | Needs | Next action |
| --- | --- | --- | --- | --- |
| AUD-01 | Verified | Public routes are one site with client-side paths. Member, gallery, and staff screens are preview shells in the same file. No migrations. Host env is limited to Ask CPEXA and optional Supabase Auth. | None for the audit | Keep later provider work behind the same server |
| AUD-02 | Verified | This ledger | None | Update it at the end of each slice |
| AUD-03 | Verified | Order below | None | Membership labels are updated. The live account route is connected to Supabase Auth |
| WEB-01 | In progress | Chrome checked Home, About, Consulting, Corporate Training, Membership, Events, Resources, Ask, Contact, Privacy, and Terms. Each deep link shows its own heading and hides the homepage. Join, sign-in, and reset post to the account route. Public page copy now uses the approved FAQ wording. Member, gallery, and staff screens remain samples. | Captions, Houston details, and any counsel-written Privacy or Terms replacement | Keep the public routes; do not treat a saved account as a membership |
| WEB-02 | Verified | Homepage headline is Expertise in Motion. The hero canvas autoplays and keeps drawing, with the control reading Pause motion. Four feature cards are present, and the events card opens on hover to a link for `/events`. | None for this behavior | Leave the hero and cards as they are |
| WEB-03 | Verified | `/events/houston-workshop` shows the published Ticket Tailor event whose name includes Houston, including that event's date. With no such event, the date stays unconfirmed and no registration control is shown. The page asks `GET /api/events` and adds Register on Ticket Tailor only after that route returns a checkout URL on tickettailor.com. No price or venue is invented. Events → workshop → Back to Events restores the tab and scroll. Browser Back returns to the workshop. | Venue, time, agenda, speakers, and imagery from CPEXA | Show the published event's own date |
| WEB-04 | Verified | Resource search and the Leadership filter survive a trip to the article and back, including scroll position. Closing Ask CPEXA returns focus to its button. No model, payment, or Ticket Tailor request was made. The library is three published answers from `faqs.json`: internal controls, program value, and cardholder training. | Any further approved resources | Add a resource only from approved CPEXA wording |
| WEB-05 | In progress | Public pages use approved FAQ wording. Membership does not publish dollar amounts until CPEXA approves them. Privacy and Terms state the account, billing, event, and contact facts already in force. The library holds three published answers, not a 15-item launch list. Houston still has no booking link. | Captions, Houston details, any counsel-written replacement for Privacy or Terms, and further approved resources, events, and recordings | Do not invent a venue, a booking link, a refund exception, or a waitlist |
| CORE-01 | Verified | `POST /api/account` accepts signup, sign-in, recovery, session, and sign-out. On November 30, 2026 the live site returned `connected: true` for a session check, so the Vercel project has `SUPABASE_URL` and `SUPABASE_ANON_KEY`. The session cookie is httpOnly and is not returned in the JSON body. Signup does not grant membership or take payment. Without those values the forms save and send nothing. | Allow `https://cpexa-website.vercel.app/reset-password` in the Supabase redirect URLs so a reset link returns to this site | Keep the keys in Vercel. Do not put them in the repo |
| CORE-02 | In progress | Signup, sign-in, and recovery post to this site. Reset mail is Supabase's own mailer. General contact notes go to info@cpexa.com. Human-assistance notes go to myexpert@cpexa.com. `POST /api/contact` emails that mailbox through Resend. On December 1, 2026 both `RESEND_API_KEY` and `RESEND_FROM` were reported set in Vercel. The build copies them on the next deploy. The form stays on the page and does not open the visitor's email app. The site does not keep a copy. | A live note that arrives in the updates mailbox, recorded in Final QA | Run the contact mail checklist at final QA. Do not change DNS |
| MEM-01 | In progress | `POST /api/billing` opens Stripe Checkout for a signed-in account using `STRIPE_PRICE_ID` and, when set, `STRIPE_COUPON_ID`. Membership is an active Stripe subscription for that account email. The success page does not grant it. `POST /api/stripe-webhook` checks `STRIPE_WEBHOOK_SECRET` and records the paid customer. On November 30, 2026 the live site rejected an unsigned webhook, so that secret is present in the running deployment. The build copies those four names. The portal default redirect link is `https://cpexa-website.vercel.app/membership` until the production domain exists. The public FAQ states Charter Membership at $240 through December 31, 2027, a standard first year of $399 after that, and a $299 renewal for continuous membership. A failed renewal has a 30-day grace period with full access. Fees stay nonrefundable. | One sandbox payment, recorded in the Final QA checklist | Member pages stay samples. Run the membership payment checklist at final QA. Replace the portal redirect link at REL-01 |
| MEM-02 | Blocked | Member screens are samples and do not enforce access | MEM-01 | Do not treat the sample member home as protected |
| STAFF-01 | In progress | `/staff` checks the signed-in account against `STAFF_ACCESS` and any staff row in `staff_workspace`. The roles are owner, editor, and reviewer. A membership does not open the page. The server rejects a section the role cannot open. The build copies `STAFF_ACCESS` and `SUPABASE_SERVICE_ROLE_KEY` on the next deploy. | The workspace key and `supabase/staff.sql` on the Supabase project | Do not invent staff users |
| STAFF-02 | In progress | An owner or editor can publish a page headline, supporting text, and photo, build an event with a photo and an optional Ticket Tailor link, and publish a resource with a photo. Photos are stored in the public Supabase bucket `site-media`. An owner can publish an approved answer and add up to five staff emails. Published text and photos are served from `GET /api/content`. The screen does not upload a video or keep a visitor's AI conversation. | Confirm a published photo appears on the live page | Do not retain Ask CPEXA conversations |
| PAGE-01 | In progress | `/admin/pages` edits marketing pages with Puck. Draft columns and published columns are separate. Owner and editor can save and publish. Reviewer and members cannot. A published page is served at `/{slug}` from the published snapshot. Draft-only addresses return 404. `supabase/marketing-pages.sql` grants anonymous select on published columns only. | Run that SQL on the Supabase project before the editor can save | Do not apply the migration to production from this change |
| EVT-01 | In progress | `GET /api/events` lists published Ticket Tailor events when `TICKETTAILOR_API_KEY` is set. The client publishes an event in Ticket Tailor and it joins the list. No event id is stored in Vercel. Drafts, past events, and checkout URLs outside `tickettailor.com` are left out. The Houston page uses the published event whose name includes Houston and shows that event's date. Ticket Tailor `online_event` marks the event online or in person. An online event links to `/events/{id}/watch`. A past online event is returned as a recording for the member gallery. The result is cached for 60 seconds. This page does not take payment. Connecting Ticket Tailor payments to the CPEXA Stripe account is a Ticket Tailor box-office setting. On December 1, 2026 the live route reached Ticket Tailor with that key. | Publish the events that should appear. A draft or a past date stays off the list | Do not invent a venue, price, agenda, or booking URL |
| EVT-02 | In progress | The same route reads Cloudflare Stream live inputs when `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_STREAM_TOKEN` are set. The token is read-only. `broadcast` is `off`, `connected`, or `live`. The Houston page can say Stream is connected, or that a broadcast input is live. The response never includes a playback URL, a video uid, or a stream key. The route does not create live inputs. A ticket does not unlock video. Member and gallery screens stay samples. On December 1, 2026 the live route reached Cloudflare Stream. No broadcast input was live, so the Houston page can say Stream is connected and still does not play video. | A permitted member account is still required before any playback | Do not issue playback links |
| EVT-03 | Blocked | No provider notices or recordings pipeline | EVT-02 | Do not auto-publish |
| EVT-04 | In progress | `/members/recordings` shows past online Ticket Tailor events for an active member as a collage in date order. Choosing one opens that recording in a dialog. The dialog, the streaming page, and the rewatch page do not play a video and do not receive a playback URL. A ticket does not open them. | A published online recording file and its rights | Do not issue a playback link or mark the gallery complete from a sample player |
| AI-01 | In progress | `POST /api/ask` answers from `faqs.json`, now loaded with the approved Phase 1 and Phase 2 public answers. A question that does not match those answers is not sent to OpenAI. The chat offers `CPEXA_PERSON_EMAIL` as a mailto link when that variable is set. The live site hands out-of-scope questions to `rondadj@cpexa.com`. Internal notes, including any enrollment cap, are omitted. OpenAI is called only when `OPENAI_API_KEY` is set, only for a matching FAQ, and only after the per-browser and per-instance limits pass. The model can state a price only when that FAQ states it. The membership page states the same published rates and can open Checkout. | The OpenAI monthly budget on the account that holds the key | Keep the key and mailbox in Vercel, not in the page. Update the membership page only when CPEXA wants those rates shown there |
| AI-02 | In progress | Contact, consulting, training, and human-assistance notes are addressed to rondadj@cpexa.com. The staff list is still three hard-coded rows. | The live contact-mail check in Final QA, and the response standard | Do not treat the sample staff list as a mailbox |
| AI-03 | Blocked | Saved threads are two sample buttons, not per-member records | CORE-01 and a member opt-in | Do not claim cross-device history |
| AI-04 | Blocked | No Dropbox destination | A restricted client Dropbox and permission to export | Do not export chats |
| AI-05 | Blocked | Proposed retention periods are not confirmed | Written retention, consent, and deletion rules, plus the operator | Do not delete or retain real personal data |
| QA-01 | Blocked | Real signup, Stripe, Ticket Tailor, Stream, and AI journeys cannot run. The membership payment steps and the two contact-mail addresses are the Final QA checklist. | The slices above, 30 agreed questions, and the agreed concurrency check | Record pass or fail on the Final QA checklist, only against the live site |
| QA-02 | Ready | Keyboard handlers exist for dialogs, the Ask panel, and feature cards. Full browser matrix is not run. | Final testing window and representative devices | Run the matrix when the public slice is stable |
| OPS-01 | Blocked | No isolated backup or restore | Backup destination, frequency, and named operators | Do not connect live data |
| OPS-02 | Blocked | No operating guide beyond this ledger and the README | Training dates and credential handoff | Write guides when the matching slice exists |
| REL-01 | Blocked | No written design approval and no launch checklist sign-off. The Stripe Customer Portal default redirect link is `https://cpexa-website.vercel.app/membership`. The Supabase reset redirect is `https://cpexa-website.vercel.app/reset-password`. | Brian for outstanding payments and CPEXA written approval. When the production domain is added, change both links to that domain in the Stripe sandbox, in Stripe live mode, and in Supabase | Do not change DNS or launch |

## Build order

1. Audit. Done in this ledger.
2. Public routes and the Houston journey. Journey behavior is verified. Public pages use the approved FAQ wording. Page changes, dialogs, event lists, and the sections below the hero use a short motion. Reduced motion turns that off. The hero canvas is unchanged. Member, gallery, and staff screens stay samples.
3. Accounts and access. Signup, sign-in, and reset call Supabase Auth on the live site. Member pages stay samples. Contact notes are addressed to rondadj@cpexa.com and send when Resend is connected.
4. Membership and staff editing. Checkout uses the saved Stripe price and coupon. A person is a member only after Stripe reports an active subscription. Staff editing is blocked on named staff.
5. Ticketing and stream. Published Ticket Tailor events join the events list from the box office. The Houston page can open registration, and the site can report a Cloudflare Stream connection. Playback, recordings, and DNS stay blocked. Ask CPEXA answers from published FAQs, with OpenAI used only after the guardrails pass.
6. QA, training, and handoff. The membership payment check and the two contact-mail addresses are the Final QA checklist. Blocked on the slices above.

Service setup can proceed when Brian supplies access. It does not unblock content that CPEXA still has to approve.

## Final QA

Run this when the public slices are ready for the launch check. Record pass or fail against the live site. The success page does not grant membership. Membership is an active Stripe subscription for the signed-in email.

### Membership payment

- [ ] Stay in Stripe test mode.
- [ ] On https://cpexa-website.vercel.app, create an account or sign in.
- [ ] Open Membership and choose Continue to payment.
- [ ] Pay with the Stripe test card `4242 4242 4242 4242`, any future expiration date, and any CVC and ZIP.
- [ ] Stripe shows the payment.
- [ ] The signed-in account comes back as a member.

### Contact mail

Two addresses. Keep them separate. Record the address used for each line.

- [ ] Resend From. This is `RESEND_FROM` in Vercel. It is the address the message is sent from, and it must be a sender on a domain verified in Resend.
- [ ] Updates mailbox. This is where the contact notes arrive. The form sends them to rondadj@cpexa.com.
- [ ] On https://cpexa-website.vercel.app/contact, send one note from the form. Stay on the page.
- [ ] The page says the note was sent to rondadj@cpexa.com.
- [ ] The updates mailbox receives that note.
- [ ] The received note shows the Resend From address, and the visitor's address is available for the reply.

### Houston registration and broadcast

Run this after the Ticket Tailor event is published and the Cloudflare Stream token is in Vercel. The page must stay quiet until then.

- [ ] `TICKETTAILOR_API_KEY` is set in Vercel, and the site was redeployed after that. Later events do not need a new Vercel value.
- [ ] Ticket Tailor payments are connected to the CPEXA Stripe account in the Ticket Tailor box office.
- [ ] A newly published Ticket Tailor event appears on https://cpexa-website.vercel.app/events without a code change.
- [ ] On https://cpexa-website.vercel.app/events/houston-workshop, Register on Ticket Tailor opens the published checkout on tickettailor.com.
- [ ] The page still does not show a venue, price, agenda, or speakers that CPEXA has not confirmed.
- [ ] `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_STREAM_TOKEN` are set in Vercel, and the site was redeployed after that.
- [ ] The online-viewing line can say Cloudflare Stream is connected. The page does not play video.

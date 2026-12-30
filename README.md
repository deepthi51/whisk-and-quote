# Whisk & Quote — custom cake quotation marketplace (MVP)

One request, many bakeries. Customers upload a cake photo once; matching verified bakeries reply with final quotations; the customer compares, accepts one, books, and tracks the order.

**Stack:** Node 22+ (zero npm dependencies), built-in SQLite, vanilla-JS single-page front end. Run `npm start` (needs Node >= 22.5).

## Run
- `npm start` → http://localhost:3000. First run creates the admin (`ADMIN_EMAIL`, `ADMIN_PASSWORD`; a password is printed once if unset).
- `npm run demo` → same, plus clearly labelled **Demo** bakeries/reviews (`npm run demo:clear` or Admin → Settings removes them). No fake data exists outside demo mode.
- `npm test` → end-to-end API tests on a temp database.

## Config (env)
`PORT`, `DATA_DIR` (database + uploads), `COOKIE_SECURE=true` behind HTTPS, `BRAND_NAME`, `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` (see Payments and delivery).

## Key rules implemented
- Requests go only to approved bakeries matching area, cake type, egg preference, size, date, lead time and daily capacity; each bakery decides whether to quote.
- Bakeries never see customer name/phone/address until the customer books them.
- Quote → accept (held for booking window) → booking confirmation → confirmed order. Estimates ("from ₹/kg") are labelled *Estimate only* and can't be accepted.
- Free pilot: commission/subscriptions/promoted listings are admin-switchable and off by default; nobody is charged for unmatched requests.
- Cities and areas are data (Admin → Cities): expanding = add a city and its areas.

## Sign-up verification by code (OTP)
At sign-up (customers and bakeries) the person chooses **Text message to my phone** or **Email me a code**, and that one is verified with a 6-digit code (5-minute expiry, single use, 5 tries, resend limits). The server checks it, so it can't be skipped.

Codes are only **really delivered** once you configure a sender (set these before `npm start`):

**Email (free with Gmail):** turn on 2-step verification for the Gmail account, create an *App password* (Google Account → Security → App passwords), then
```
SMTP_HOST=smtp.gmail.com  SMTP_PORT=465  SMTP_USER=you@gmail.com  SMTP_PASS=<16-char app password>  SMTP_FROM="Whisk & Quote <you@gmail.com>"
```
**SMS (pick one provider with `OTP_PROVIDER`):**
```
OTP_PROVIDER=fast2sms   FAST2SMS_API_KEY=...                           # OTP route, no DLT template needed (needs a small recharge)
OTP_PROVIDER=msg91      MSG91_AUTHKEY=...  MSG91_TEMPLATE_ID=...       # needs a DLT-approved OTP template; the template must contain ##OTP##
OTP_PROVIDER=twilio     TWILIO_ACCOUNT_SID=...  TWILIO_AUTH_TOKEN=...  TWILIO_FROM=+1...
```
Request formats were checked against a mock server only; none has been tried against a live account, so send yourself a test code first.

Without a sender, the code is only printed in the server window, and the sign-up page says sending isn't set up. For local testing, `OTP_DEV_ECHO=true` shows the code on the page: never use it for real customers.
Other switches: `OTP_PHONE=false` / `OTP_EMAIL=false` remove that channel; `OTP_REQUIRED=false` turns verification off; set `OTP_SECRET` to a long random string in production.

## WhatsApp for bakers
Bakers get each matching request on WhatsApp with the cake photo, reply with a price ("1200"), check what we read, and press **Send**: only then does the customer see it. They also hear when their bakery is approved and when a customer books. With several requests open they swipe on the right one and reply, or type `#12 1200`. For "Any flavour" they can add one: `1200 Rasmalai`. Everything else is taken from the request, as on the website's form.

It is **off** until all four are set (`WHATSAPP_ENABLED=false` turns it off again):
```
WHATSAPP_TOKEN=<permanent System User token>       WHATSAPP_PHONE_NUMBER_ID=<WhatsApp > API Setup>
WHATSAPP_APP_SECRET=<App settings > Basic>         WHATSAPP_VERIFY_TOKEN=<any long random text>
```
In Meta, go to WhatsApp > Configuration > Webhook, enter `https://<your site>/api/whatsapp/webhook` and the same verify token, and subscribe to `messages`.

Create these templates in WhatsApp Manager (category **Utility**, language English `en`, or set `WHATSAPP_TEMPLATE_LANG`), with exactly these names and variables:

| Name | Header | Body |
|---|---|---|
| `bakery_approved` | none | Good news! `{{1}}` is approved on Whisk and Quote. New cake requests will reach you here. |
| `cake_request_photo` | Image | Cake request #`{{1}}` on Whisk and Quote: `{{2}}`. Area: `{{3}}`. Needed on `{{4}}`. Notes: `{{5}}`. Reply to this message with your price in rupees, for example 1200. |
| `cake_request` | none | the same body (used when WhatsApp can't show the photo: WebP, or over 5 MB) |
| `order_confirmed` | none | A customer accepted your price. Order #`{{1}}`: `{{2}}`, needed on `{{3}}`. Sign in to Whisk and Quote to see the details. |

Replies count only from the phone number of an approved bakery (verified, whenever the site verifies phones) and only with Meta's signature. Photos are handed to Meta directly and never get a public link. Messages never include the customer's name, phone or address, but the photo and notes do reach Meta, so mention WhatsApp in the privacy policy. Every message leaves `[whatsapp]` lines in the log (accepted by Meta, delivered, or why it failed), and an admin gets a notification when one fails. A failure blocks nothing. Tested against a fake Meta server only, so try it with your own number first.

## Payments and delivery
**Payments (Razorpay).** Off until `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set; until then customers pay when they get the cake. Once set, a booking is confirmed only when the customer has paid the full amount online.
- No webhook is needed: the server asks Razorpay about unfinished payments every minute, so a closed tab doesn't lose a payment.
- If money arrives for a booking that can't be confirmed, or a paid order is cancelled, it appears under Admin → Payments → *Refunds to send*. **Refund** sends it through Razorpay.
- When a paid order is completed, the bakery appears under *Bakeries to pay* with its UPI ID and amount (cake price less commission). Pay it from your own UPI or bank app, then mark it. The site does not move money to bakeries.
- Tested against a fake Razorpay server only. Try `rzp_test_` keys before live ones.

**Delivery (Borzo).** The platform arranges every rider, and bakeries do nothing after the cake is ready. They quote for the cake only. They never see the customer's address.
- **Delivery charge.** Added when the customer books and gives the delivery pincode. The site estimates the road distance between the two pincodes (`server/data/pincodes.json`, no map service) and applies the rates in Admin → Settings: a charge up to a set distance, then an amount per extra km. The per-km rate starts at 0, so every delivery costs the first amount until you set it. If a pincode is not in the list, only the first amount is charged. Pickup is free.
- Set `BORZO_API_TOKEN` to turn on automatic booking. It uses Borzo's test server until `BORZO_LIVE=true`, which books and pays for real riders.
- A rider is booked 3 hours before the delivery time (Admin → Settings) and asked to reach the bakery 90 to 60 minutes before it. Borzo's status moves the order to *Out for delivery* and *Delivered*. The customer sees the rider on a map (Leaflet, OpenStreetMap tiles) once the rider has the cake.
- If Borzo refuses, it is tried again every 10 minutes and the admin is told. If Borzo cancels or can't deliver, the order waits for the admin, who can book again or type in a rider.
- Bookings are paid from the Borzo account (`BORZO_PAYMENT_METHOD`, default `non_cash`). One that comes back as cash is cancelled, so a rider never asks the bakery for money.
- Without a token, Admin → Deliveries lists what needs a rider, and the admin types in the name, phone and tracking link.
- Tested against a fake Borzo server only.

## Accounts
Forgotten passwords are reset with a code sent to the account's email (or its verified phone if only SMS is set up). To change the admin's email, change `ADMIN_EMAIL` and restart; the password stays the same. `SUPPORT_EMAIL` is shown in the footer once set. It also publishes the privacy page at `/privacy` (text in `server/privacy.js`: keep it true to what the site collects and shares). To carry out a deletion request, use **Admin > Accounts > Delete data**.

## Email address checking
Only genuine emails are accepted. Always on: typo domains (gmial.com), throwaway domains and domains with no mail server are rejected, live on the form and again on the server. Optional paid mailbox check: `EMAIL_VERIFY_PROVIDER=kickbox` + `KICKBOX_API_KEY`, or `zerobounce` + `ZEROBOUNCE_API_KEY` (checked against mock servers only). `EMAIL_VERIFY=off` disables it; `EMAIL_VERIFY_STRICT=true` refuses sign-ups when the service is down.

## Going public
See **PUBLIC.md** (Render/Railway/Docker, settings, pre-launch checklist). Behind a host's proxy set `TRUST_PROXY=true` and `COOKIE_SECURE=true`; in `NODE_ENV=production` codes are never shown on the page and a channel is offered only if a real sender is configured.

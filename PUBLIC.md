# Putting Whisk & Quote on the internet

You need a host that (1) runs Node 22 or Docker and (2) keeps a **persistent disk**, because the database and uploaded
photos live in one folder (`DATA_DIR`). Free plans that wipe the disk on restart will lose all orders, so use them for demos only.

## Option A, Render (simplest, about $7/month)
1. Put this folder on GitHub (new private repository, upload the files; do not upload the `data` folder).
2. render.com > New + > **Blueprint** > choose the repository. Render reads `render.yaml` (Docker, 1 GB disk, health check).
3. Fill the environment screen (see `.env.example`): `ADMIN_EMAIL`, `ADMIN_PASSWORD`, email settings (`SMTP_*`),
   and optionally an SMS provider and an email-checking key. Click Deploy.
4. In a few minutes you get `https://whisk-and-quote.onrender.com`. Add your own domain under Settings > Custom Domains.

## Option B, Railway
New Project > Deploy from GitHub > add a **Volume** mounted at `/data` > add the same variables > Generate Domain.

## Option C, share from your own computer (free, temporary)
Run the app, then `cloudflared tunnel --url http://localhost:3000` for a public link while your PC is on.

## Before you tell anyone the link
- [ ] `ADMIN_PASSWORD` is long and private. Do **not** set `DEMO_MODE`.
- [ ] Sign-up verification works: the startup log says `Sign-up verification: ... email live` (or phone live). If it prints a WARNING, no sender is configured and sign-ups are unverified.
- [ ] Register with your own email and phone as a test customer and confirm the code arrives.
- [ ] Sign in as admin, open Admin > Cities, and check the city/areas you want to launch with.
- [ ] Register a real bakery, approve it under Admin > Bakeries, and run one request end to end.
- [ ] Back up the `/data` disk regularly (Render: enable disk snapshots; or download `marketplace.db` and `uploads/`).

## Email address checking (only genuine emails)
Always on: typos of big providers (gmial.com), throwaway domains, and domains with no mail server are rejected, live on the form
and again on the server. For the strongest check set `EMAIL_VERIFY_PROVIDER` to `kickbox` or `zerobounce` with its API key; they
confirm the mailbox itself exists. Choosing "Email me a code" at sign-up additionally proves the person owns the address.

## Which provider to set up first

- **Email codes: Resend.** Create an account, add and verify your domain, create an API key, then set `RESEND_API_KEY` and `EMAIL_FROM`. (SendGrid works the same way with `SENDGRID_API_KEY`.) Without a verified domain, these services only deliver to your own address.
- SMTP (including Gmail) does **not** work on Render's free plan, which blocks outgoing mail ports. Resend and SendGrid work on every plan.
- **Phone codes in India: MSG91 or Fast2SMS.** MSG91 needs a DLT-registered template. Twilio works worldwide.
- Codes expire after 5 minutes, one phone/email can request 3 codes per hour, and "Resend code" unlocks after 60 seconds.

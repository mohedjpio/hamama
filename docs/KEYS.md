# Production keys checklist

Everything below is env-config activated. With no keys the app runs fully on
local/dev fallbacks; each integration turns on when its complete env set is
present. Nothing here is committed — set these in your hosting environment.

## Email — Resend
- `RESEND_API_KEY` — API key from resend.com. Sender domain must be verified
  there first (DNS records for the domain), then set:
- `MAIL_FROM` — e.g. `MenuSaaS <orders@yourdomain.com>` (same name as in
  `.env.example` and `docker-compose.yml`; earlier drafts called it `EMAIL_FROM`)
Without these, dev logs the envelope only. Production refuses to boot.

## Online payments — Paymob (Egypt)
- `PAYMOB_API_KEY` — secret API key (Paymob dashboard → Developers)
- `PAYMOB_PUBLIC_KEY` — public key used to build the checkout URL
- `PAYMOB_INTEGRATION_ID` — card integration ID
- `PAYMOB_HMAC_SECRET` — webhook HMAC secret; configure the Paymob transaction
  webhook (processed + callback) to `https://<api-host>/api/v1/billing/webhooks/paymob`
- Optional: `PAYMOB_BASE_URL` (defaults to https://accept.paymob.com)
Covers BOTH subscription invoices and customer order checkout
(`paymentMethod: ONLINE`). The webhook is trusted only when HMAC + amount +
currency + reference all match; duplicate deliveries are idempotent.

## Media storage — Cloudinary
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
Without these, uploads go to local disk (`UPLOAD_DIR`) — fine for dev, not for
production (no CDN, not shared across instances).

## Customer notifications — Twilio (WhatsApp or SMS)
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_WHATSAPP_FROM` — e.g. `whatsapp:+14155238886` (sandbox or approved
  sender). When set, WhatsApp is used.
- `TWILIO_SMS_FROM` — used only when `TWILIO_WHATSAPP_FROM` is not set.
Customers get an Arabic status message on each order status change. Sending is
best-effort: Twilio outages never fail order operations.

## Database (production)
- `DATABASE_URL` — migration/owner connection (superuser or owner role)
- `APP_DATABASE_URL` — runtime connection for the app role (must be a
  non-superuser WITHOUT BYPASSRLS; RLS depends on it)

## Not verifiable without real keys
- Paymob: tested against a local mock of the intention API and HMAC webhooks.
  Live behavior needs a real Paymob account + test card.
- Twilio: tested against a mock of the Messages API. WhatsApp delivery needs
  an approved sender; the sandbox only reaches opted-in numbers.
- Resend: API call shape is unit-tested; real delivery needs the verified domain.
- Cloudinary: upload/delete driver tested locally; real delivery needs an account.

## Infrastructure (compose)
- `DB_OWNER_PASSWORD` — password for the Postgres owner role (compose db service)
- `TRUST_PROXY` — proxy hop count (1 behind a single load balancer); lets rate
  limits and auth audit logs see real client IPs
- `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_API_ORIGIN` — baked into the web bundle
  at build time; changing them means rebuilding the web image

## Verify after deploy
`BASE_URL=https://<api-host> node scripts/smoke.mjs` — full checklist in docs/DEPLOY.md.

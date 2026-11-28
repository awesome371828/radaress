# Radar Yaroslavl — Telegram ingestion (moderated)

This Worker is a backend scaffold for the GitHub Pages site. It does **not** publish raw channel posts. The Telegram webhook stores only a private moderation marker (message ID, timestamp, and whether text/media exists); it deliberately does not store message text, media, coordinates, routes, or operational details.

## 1. Create Cloudflare resources

1. Create a Cloudflare Worker named `radar-yaroslavl-api`.
2. Paste `worker.js` into its editor and deploy.
3. Create a Workers KV namespace named `RADAR_KV` and bind it to the Worker using the exact binding name `RADAR_KV`.
4. Add these Worker secrets/variables (never commit them to Git):
   - Secret `BOT_TOKEN`: token from BotFather (rotate the token already pasted into chat before using it).
   - Secret `TELEGRAM_WEBHOOK_SECRET`: a random 32+ character value using letters, digits, underscore or hyphen.
   - Secret `ADMIN_SECRET`: another independent random 32+ character value.
   - Variable `CHANNEL_ID`: numeric Telegram channel ID (must be obtained from a legitimate channel update; do not guess).
   - Variable `ALLOWED_ORIGIN`: `https://awesome371828.github.io`.

## 2. Register Telegram webhook

After deploying, set the webhook URL to:

`https://YOUR-WORKER.workers.dev/telegram/webhook`

Use Telegram's `setWebhook` method with:
- `url`: the Worker webhook URL above
- `secret_token`: the value of `TELEGRAM_WEBHOOK_SECRET`
- `allowed_updates`: `["channel_post"]`

Do this from a secure terminal or a password manager's API client. Do not paste the bot token into GitHub, website JavaScript, chat messages, screenshots, or browser code. Do not expose the token in command history.

The bot must be an administrator of the channel so Telegram can deliver channel_post updates. No posting permission is required.

## 3. Moderation workflow

- `GET /api/admin/pending` with header `x-admin-secret: ADMIN_SECRET` lists private markers only.
- An authorized moderator independently checks the original public channel post and writes a short, non-operational public-safety summary.
- `POST /api/admin/publish` with header `x-admin-secret: ADMIN_SECRET` and JSON body:
  `{"summary":"Проверяйте официальные уведомления региональных служб.","category":"public_notice","sourceId":"TELEGRAM_MESSAGE_ID"}`
- The Worker rejects summaries containing operational military/drone/weapon terms, coordinates, URLs, usernames, or multi-digit numbers. Approved summaries expire after 30 days.
- `GET /api/public` returns only approved summaries.

Allowed categories: `infrastructure`, `weather`, `roads`, `public_notice`, `other`.

## 4. API

- `POST /telegram/webhook` — Telegram webhook; authenticated by Telegram's secret header.
- `GET /api/public` — public approved summaries.
- `GET /api/admin/pending` — private pending markers; requires admin secret.
- `POST /api/admin/publish` — publish a manually reviewed safe summary; requires admin secret.

CORS is limited to the GitHub Pages origin by default. Change `ALLOWED_ORIGIN` only if the site origin changes.

## Important

This is a backend source scaffold, not a deployed service. A Cloudflare account owner must create the Worker, KV namespace, bind secrets, and register the webhook. Do not put credentials in the repository. The public map must not show exact locations, trajectories, approach times, target predictions, or live tactical tracking.

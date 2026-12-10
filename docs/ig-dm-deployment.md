# Instagram DM bot on Core

The app sends DMs to `http://ig-bot:8787/ig/send` on the private Compose network. The `ig-bot` service builds from `integrations/ig-dm-bot/Dockerfile` and uses the Playwright 1.57 Chromium image. Keep its `INBOUND_SECRET` in `secrets/ig-bot.env`; the app's `IG_DM_WEBHOOK_SECRET` must match. Do not expose port 8787 publicly.

Mount `secrets/ig-bot-data` at `/bot/data` to retain `cookies.json` and `state.json` across container restarts. Mount `data/ig-bot-logs` at `/bot/logs`. The service runs as UID 1000. Configure the app's `IG_DM_WEBHOOK_URL` through Compose to override the old localhost URL. Start the bot and recreate the app container after changing Compose; rebuilding the app image is unnecessary for an environment-only change.

Verify `/health` from the app container, then call `/ig/status` with the webhook secret to check the saved Instagram session. These checks do not send a message. If login status reports logged out, refresh the session interactively and replace `cookies.json` securely; do not retry a live DM until login passes. A successful HTTP 202 means the send was queued, not delivered. Inspect bot logs and the lead activity before retrying to avoid duplicates.

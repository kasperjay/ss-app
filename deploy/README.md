# Spectral Soundworks on core

`ss-app` is the application source. Stage it in `/opt/stacks/spectral-soundworks/app` and place `deploy/compose.yml` at `/opt/stacks/spectral-soundworks/compose.yml`. Keep `.deploy.env` and `secrets/app.env` on core only. The `db` and `app` services run under one Compose project; PostgreSQL has no host port. The app listens only on core's Tailscale address at port 3003. The optional public gateway starts with a 404-only configuration and requires an explicit allowlist of portal actions.

Do not use `npm run launch` or `prisma migrate dev` on the server. To start the stack after restoring the database:

```bash
cd /opt/stacks/spectral-soundworks
docker compose --env-file .deploy.env up -d --build db app
docker compose --env-file .deploy.env exec app npx prisma migrate deploy
```

Backups consist of a PostgreSQL custom-format dump, project uploads, and the image cache. `deploy/backup.sh` writes timestamped snapshots to the TrueNAS backups mount at `/mnt/backups/homelab-apps/spectral-soundworks`. A recovered PostgreSQL 15 export from November 27 is kept there separately as `ss-recovered-20261127.dump`. Test a restore before pruning snapshots.

The public gateway binds to core's loopback address on port 3013. After every app build, generate its action allowlist on core without writing the manifest's encryption key to disk:

```bash
cd /opt/stacks/spectral-soundworks
docker run --rm --entrypoint cat spectral-soundworks-app:latest /app/.next/server/server-reference-manifest.json | node app/deploy/generate-gateway.mjs /dev/stdin gateway/default.conf
docker compose --env-file .deploy.env --profile public up -d portal-gateway
```

The script fails closed if the expected five client actions change. Restart `portal-gateway` to load an updated allowlist. Tailscale Funnel can forward public HTTPS port 10000 to `http://127.0.0.1:3013` without exposing the CRM port. Never point a public proxy directly at the app's port 3000 or its Tailscale port 3003. Admin routes, the ingestion API, and uploads remain private. Update `NEXT_PUBLIC_APP_URL` and rebuild when the public portal hostname changes.

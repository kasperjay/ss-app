# Spectral Soundworks on core

`ss-app` is the application source. Stage committed source in `/opt/stacks/spectral-soundworks/app` and place `deploy/compose.yml` at `/opt/stacks/spectral-soundworks/compose.yml`. Keep `.deploy.env` and `secrets/app.env` on core only. See [source reconciliation](../docs/source-reconciliation-20261201.md) for the maintained checkout and recovered server changes.

The `db` and `app` services run under one Compose project; PostgreSQL has no host port. The admin app binds to core's loopback address at `127.0.0.1:3003`. Tailscale Serve exposes it privately at `https://core.tailbeea24.ts.net:8446/`. `TAILSCALE_IP` is no longer required by the deployment template. The optional public gateway requires an explicit allowlist of client routes and actions.

Do not use `npm run launch` or `prisma migrate dev` on the server. After restoring the database:

```bash
cd /opt/stacks/spectral-soundworks
docker compose --env-file .deploy.env up -d --build db app
docker compose --env-file .deploy.env exec app npx prisma migrate deploy
```

Backups consist of a PostgreSQL custom-format dump, project uploads, and the image cache. `deploy/backup.sh` writes timestamped snapshots to the TrueNAS backups mount at `/mnt/backups/homelab-apps/spectral-soundworks`. A recovered PostgreSQL 15 export from November 27 is kept there separately as `ss-recovered-20261127.dump`. Test a restore before pruning snapshots. The source checkout is not a backup of these runtime records and files.

The public gateway binds to core's loopback address on port 3013. After every app build, generate its action allowlist on core without writing the manifest's encryption key to disk:

```bash
cd /opt/stacks/spectral-soundworks
docker run --rm --entrypoint cat spectral-soundworks-app:latest /app/.next/server/server-reference-manifest.json | node app/deploy/generate-gateway.mjs /dev/stdin gateway/default.conf
docker compose --env-file .deploy.env --profile public up -d portal-gateway
```

The script fails closed if the expected five client actions change. Restart `portal-gateway` to load an updated allowlist. Tailscale Funnel forwards public HTTPS port 10000 to `http://127.0.0.1:3013` without exposing the CRM. Never point a public proxy directly at the app's port 3000 or its host port 3003. Admin routes, the ingestion API, and uploads remain private. Update `NEXT_PUBLIC_APP_URL` and rebuild when the public portal hostname changes.

Make future source changes in the maintained Git checkout, verify and commit them, then deploy that revision. Bring emergency server edits back into Git before replacing the source directory. Keep secrets, database volumes, uploads, caches, dependencies, and generated clients outside source synchronization.

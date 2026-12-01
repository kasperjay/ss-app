# Source reconciliation — December 1, 2026

## Canonical source and deployed state

The maintained Git checkout is `C:\Users\kaspe\Documents\ss-app`, repository `https://github.com/kasperjay/ss-app`. The reconciliation branch is `chore/reconcile-core-20261201`, based on self-hosting commit `57d2d36`.

Before relocation, `C:\Users\kaspe\Documents\ss-app` held the older copy at `7dfd691`. Ignoring line endings, 277 compared source files were identical; the workspace copy had nine changed files and three additional portal-access files. Deployment files were also added by `57d2d36`.

After reconciliation, the user moved the complete checkout from `Documents\workspace\ss-app` to `Documents\ss-app`. Git metadata, branch `chore/reconcile-core-20261201`, and commit `01c1f21` were verified at the new location. The old workspace path is no longer present.

Core runs `/opt/stacks/spectral-soundworks/app` without Git metadata. Its source included later location-verification, ingestion, scoring, calendar timeout, and location-evidence UI changes. These have been recovered into the maintained checkout. The reply-triage/sequence migration was present on disk but hidden by the broad `*.sql` ignore rule; it is now tracked explicitly. Database dumps remain ignored.

## Runtime data is separate

Core's `data/uploads` mounts at `/app/public/uploads`; `data/post-images` mounts at `/app/data/post-images`. All four compared project audio filenames were present in the uploads mount. Database state, uploads, image caches, secrets, generated Prisma clients, dependencies, and build output are not source synchronization inputs. This reconciliation does not establish database equivalence between old copies.

## Deployment access

The admin app binds to `127.0.0.1:3003` on core and is served privately through Tailscale Serve at `https://core.tailbeea24.ts.net:8446/`. The separate allowlisted gateway binds to `127.0.0.1:3013` and is published through Funnel at port `10000`. The deployment template reflects the loopback admin binding.

## Future changes

Make and commit changes in the maintained checkout, then deploy the committed source to core. Keep operational data and credentials on core. When emergency edits occur on core, bring them back into Git before the next deployment. Retain the older folder until any separate non-code content has been reviewed.

## Verification

The recovered source is checked in an isolated container based on the deployed app image, with source mounted read-only and network access disabled. Checks cover the Node test suite, scraper/enrichment tests, portal access tests, and TypeScript compilation. Production containers and database records are not changed by these checks.

Results: 176 Node tests, 11 scraper/enrichment tests, 3 portal-access tests, and 19 discovery/ingestion/upload/theme tests passed (209 total). TypeScript compilation passed using the image's generated Prisma client, with the recovered source mounted read-only.

# Reachout V2

Lead-page generation and the batch CLI use the same versioned policy. The policy validates all required Instagram and email variants before a write. It keeps passing variants during retries, asks the model to repair failing variants, and stops after three attempts. Spotify verification controls whether a release title is available for personalization. Social post evidence is limited to dated, first-person non-event captions from the past 90 days. Live claims use the structured show context. Undated venue promotions found in artist bios and undated screening signals are excluded. Contact emails are stripped from bios and captions. Set `REACHOUT_MODEL` to override the default model, `gpt-4.1`. The validator checks defined patterns and document structure. Review the resulting claims and writing before using a draft.

The free first-song offer requires a lead link through an outreach attempt belonging to an active Portfolio Building campaign. The draft transaction checks that membership still matches the generation context. Full generation replaces only unselected reachout drafts and records the activity in the same serializable transaction. Selected drafts and drafts from other sources stay in place. Single-variant regeneration checks the draft’s lead, source, tone, and original body before updating it and recording the activity. If a transaction conflicts or fails, retry generation after reviewing the current draft set.

## Preview a real lead

Run from the application root with its normal database and model configuration.

```sh
node scripts/generate-all-drafts.js --preview --lead <lead-id>
```

Preview uses the real generation API and prints validated text. It skips all draft, activity, and agent-run writes and has no send path. Use `--dry-run` to inspect eligibility and available lead context without a model call. The legacy refresh entry point delegates to the same guarded CLI. `--force` opts existing reachout sets into batch generation and still preserves selected drafts.

## Deployment checks

Run the Node test suite and TypeScript checks against the candidate source. Preview leads with and without email and leads with sparse and rich evidence. Confirm that each accepted claim is supported and that each variant gives the artist a distinct reason to reply. Verify the offer for a campaign member and its absence for a nonmember. If there are no active members, use an isolated fixture with explicit membership. Keep the production database read-only during previews. Follow the Core deployment instructions once the previews and build pass.

## Verification on Core

The December 3 read-only preview accepted 12 variants across Saintpeeler, LIFT THE CURSE, PINWHEEL, and Faulty Cognitions using `gpt-4.1`. Saintpeeler and PINWHEEL each needed one correction. Core had one active Portfolio Building campaign with zero linked leads, so offer generation used a separate synthetic artist and returned four complete variants. An isolated PostgreSQL database verified active and paused membership, rollback after a forced activity failure, and preservation of selected and manual drafts. No production drafts or activity records were written during previews, and no outreach was sent.

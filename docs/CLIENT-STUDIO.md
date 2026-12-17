# Client Studio implementation plan

Build on the private Next.js library. A single agency operator maintains one durable SQLite store. Only explicitly published snapshots cross the client boundary. Keep template IDs, manifests, captures and exports unchanged.

1. Protect the operator workspace, add durable records and import business profiles.
2. Search businesses, review sources, merge duplicates and prioritize opportunities.
3. Inspect mobile and desktop evidence and capture observed issues.
4. Rank vault references, generate editable copy and render portable multi-page demos.
5. Issue private expiring presentations with responsive comparisons and revocation.
6. Prepare outreach for review, record contact and track follow-ups and exclusions.
7. Accept proposals, collect briefs and assets, manage changes, billing and handover.
8. Batch production, video walkthroughs and outcome reporting.

Run one final verification pass across the combined workflow. External provider calls are opt-in.

## Start the operator workspace

Use Node 24 with a persistent filesystem and a single Next.js instance. Run `npm ci`. Set `STUDIO_PASSWORD` to a unique random password of at least 16 characters in a gitignored `.env.local` before starting Next. Generate a value with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Keep it private. Run `npm run dev`, open /studio and use the browser login as `owner`. Closing the browser session clears cached Basic credentials in most browsers.

When configured, Basic authentication covers the vault including public assets. Without this password Studio is disabled and the original local library remains accessible. Never expose the unconfigured vault. External sharing requires a reachable HTTPS origin, forwarded Host preserved, persistent storage and a gateway with rate limits. Keep the build server and database private. Back up the SQLite database consistently, including WAL data. Ephemeral serverless disks lose records. The app creates .studio automatically.

| Optional setting | Purpose |
|---|---|
| STUDIO_DIR | Persistent private directory outside public/ |
| STUDIO_SENDER | Signature for reviewed outreach drafts |
| GOOGLE_PLACES_KEY | Places API (New) Text Search with billing enabled |
| PAGESPEED_KEY | Google PageSpeed Insights quota for mobile and desktop |
| OPENAI_API_KEY and STUDIO_MODEL | Optional Chat Completions hero copy, default gpt-4.1-mini |
| CHROMIUM_PATH and FFMPEG_PATH | Executable paths for video. Install Chromium with Playwright or use system Chromium. FFmpeg with libx264 must be on PATH or configured. |

## Work a prospect

1. Add one business, choose a Google Maps match or import UTF-8 CSV with a header row. Up to 500 rows are accepted. Only name is required. Use verified business details and honor source licensing, permitted storage and contact rules. Places queries send the search to Google. Results are reviewed individually. Do not retain restricted provider content. Save only independently verified facts that may be used in client work.

```csv
name,industry,city,website,state,contact,email,phone,services,rating,reviews,source
Example Co,Roofing,Austin,,Unknown,,,,"Repair, Installation",0,0,Manual
```

2. Filter and review high scores first. The score is a heuristic based on site status, contact, ratings, reviews, services and audit findings. Missing data stays unknown. Matching place ID, phone, email, host or normalized name and city skips a duplicate. Check branches of the same brand manually.
3. For existing sites, Audit sends the website URL to Google PageSpeed. Review lab results and replace findings with specific, verified observations before publishing. Upload screenshots if the API does not return images. For other businesses skip directly to Website.
4. Generate locally or opt into OpenAI for headline, intro and action copy. Only the business name, industry, city, services, about text and direction go into this prompt. The generator uses the chosen vault reference for design cues and palette. It renders its own HTML without copying draft content or assets. Upload approved cover art. Batch generation creates up to 25 local drafts without overwriting existing demos.
5. Check the four pages and review the client-facing audit. Enter proposal terms, optional hosted payment and scheduling URLs, link lifetime and optional load counting. Publishing creates an unlisted bearer link on the current origin. Anyone holding that URL can see the snapshot and respond, including accepting and uploading images. Share it privately. Revoke it when needed. No identity verification or legal signature service is included. Republishing changes the URL and resets approval. Acceptance carries forward only for unchanged price, scope and timeline.
6. Review outreach drafts. The operator chooses whether to contact anyone and records sends manually. Follow-ups use UTC dates. Opt-outs revoke the pitch, suppress drafts and remove follow-ups. Retain suppression records when needed. Removing a lead deletes its exclusion record.
7. Refresh Project to see the client brief, image submissions, change requests and acceptance. Confirm payment with the external processor before recording it. Share a handover URL for approved files. ZIP export uses the current draft. It contains a static site with contact links. Connect live booking, forms and other business integrations before a production launch.
8. Export MP4 renders four seven-and-a-half-second stills without audio. Analytics show stage counts, last recorded channels and optional loads for current links, including homepage frames. Visits are not unique people.

## Verify

Run npm run validate, npm run build, npm run typecheck, npm run lint and npm test. Use npm run e2e for the existing library with STUDIO_PASSWORD unset. Run npm run e2e:studio against the production build for isolated test data and a temporary password on port 3211. Set FFMPEG_PATH to include video in the latter check. Both browser suites honor CHROMIUM_PATH.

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

The website authoring skill also stores local work under `.studio/`. Keep this directory when clearing build caches. To separate client records from draft assets, configure `STUDIO_DIR` before creating the first record. Changing the setting later does not migrate an existing database.

For standalone `npm run capture` and `npm run studio -- audit` against a protected local preview, set the matching `STUDIO_PASSWORD` in the shell environment too. These commands use Basic authentication only for the specified loopback origin. The combined `npm run studio -- verify` command starts its own local server with a temporary password and separate storage. See [Studio V2](STUDIO.md) for the authoring workflow.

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
3. For existing sites, choose local Lighthouse or send the URL to Google PageSpeed. Review lab results and replace findings with specific, verified observations before publishing. Upload screenshots if the API does not return images. For other businesses skip directly to Website.
4. Generate locally or select Ollama, Gemini, Groq or OpenAI for headline, intro and action copy. Only the business name, industry, city, services, about text and direction go into this prompt. The generator uses the chosen vault reference for design cues and palette. It renders its own HTML without copying draft content or assets. Upload approved cover art. Batch generation creates up to 25 local drafts without overwriting existing demos.
5. Check the four pages and review the client-facing audit. Enter proposal terms, optional hosted payment and scheduling URLs, link lifetime and optional load counting. Publishing creates an unlisted bearer link on the current origin. Anyone holding that URL can see the snapshot and respond, including accepting and uploading images. Share it privately. Revoke it when needed. No identity verification or legal signature service is included. Republishing changes the URL and resets approval. Acceptance carries forward only for unchanged price, scope and timeline.
6. Review outreach drafts. The operator chooses whether to contact anyone and records sends manually. Follow-ups use UTC dates. Opt-outs revoke the pitch, suppress drafts and remove follow-ups. Retain suppression records when needed. Removing a lead deletes its exclusion record.
7. Refresh Project to see the client brief, image submissions, change requests and acceptance. Confirm payment with the external processor before recording it. Share a handover URL for approved files. ZIP export uses the current draft. It contains a static site with contact links. Connect live booking, forms and other business integrations before a production launch.
8. Export MP4 renders four seven-and-a-half-second stills without audio. Analytics show stage counts, last recorded channels and optional loads for current links, including homepage frames. Visits are not unique people.

## Work without an OpenAI key

Open **Add leads** to paste or upload CSV, or enter one business manually. In **Website** keep **Local template** selected. Use **Download Codex brief ZIP** before or after generating the draft. Extract it in a separate folder and give Codex the included START-HERE.md. The package contains the available website files, design direction, contact information, audit findings and screenshots. Inspect the files before sharing. The exporter excludes client links, offer terms, payments, credentials and CRM history. A separate Codex session handles implementation. Export itself makes no external requests.

For **Audit → Run local Lighthouse**, install Chromium with `npx playwright install chromium` or set CHROMIUM_PATH to a supported browser. This option needs an OS that supports sandboxed Chromium, access to public HTTPS on port 443 and public IPv4 DNS. Chromium uses a temporary profile and a local proxy that checks each connection. Local audits contact the site and its resources. Use a separate restricted host for untrusted sites. Allow up to 150 seconds for both views. The PageSpeed button remains available independently.

### Optional providers

Use the gitignored .env.local file on the Studio host. Restart the server when changing settings. Keep secrets out of client-side variables and Git. See [Gemini keys](https://aistudio.google.com/apikey), [Groq keys](https://console.groq.com/keys) and [Apify integrations](https://console.apify.com/settings/integrations). Configure only the providers you use.

```dotenv
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
GROQ_API_KEY=
GROQ_MODEL=llama-3.1-8b-instant
OLLAMA_MODEL=llama3.2
APIFY_TOKEN=
APIFY_TASK_ID=
```

For local AI install [Ollama](https://ollama.com/download) on the same server, start its service and run `ollama pull llama3.2`. The model must be available locally through 127.0.0.1 on port 11434. Studio never downloads a model for you. For hosted providers choose an available model from your account, confirm its price and review data retention terms before use. Free tiers and model availability vary.

Choose **Copy provider** separately for Website and Outreach. Hosted requests send business name, city, industry, description and services. The website request adds design direction. Outreach adds channel, published headline, action and first finding. Emails, phone numbers and private links are not dedicated prompt fields. Keep secrets out of free text. Review drafts before sending. No automatic fallback uses another provider.

### Apify discovery

1. In **Discover**, enter a dataset ID or owner~name. Public data may be accessible without a token. Private datasets need APIFY_TOKEN with read access. Set offset and batch size (1–100). Reading an existing dataset does not start an actor.
2. Review the results. Check verified rows for bulk import or edit one with **Review**. The importer recognizes common business name, category, city, website, phone, email, review, rating and place ID fields. Invalid records and permanently closed businesses are skipped. Unknown actor schemas can be mapped manually through CSV. Check source licensing and permissible storage before importing.
3. To run an existing saved task, first configure its input, actor permissions and budget in Apify. Set APIFY_TASK_ID and APIFY_TOKEN. Expand **Run a saved Apify task** and confirm only after reviewing the potential charges. **Check run** refreshes the last run. When it succeeds choose **Use result dataset**, then **Review dataset**. If a start request times out, check your Apify console before retrying. No scheduled scraping runs.

### Usage and spend

**API usage** counts server requests from this database by UTC month, including failed attempts. A two-device audit reserves two calls. Google Places defaults to a local cap of 1,000 Text Search Enterprise requests, 1,000 included calls and $35 per thousand beyond the allowance. Lower this for shared billing accounts. Provider allowances, free credits and account-wide usage must be checked separately. The Studio counter cannot see other apps. Apify actor charges are separate from HTTP request counts. The latest run shows usageTotalUsd when returned by Apify.

STUDIO_RATES customizes estimates and monthly request limits. Use a single JSON line in .env.local. This example disables OpenAI and limits Places and Groq.

```dotenv
STUDIO_RATES='{"places":{"cap":500},"openai":{"cap":0},"groq":{"cap":100}}'
```

Available keys are places, pagespeed, lighthouse, ollama, gemini, groq, openai and apify. Use cap for maximum attempts, free and perThousand for request pricing, or inputPerMillion and outputPerMillion for token pricing in USD. Use your plan's rates. Estimates use current settings throughout the month and omit taxes and tier changes. Token estimates require reported token counts for every attempt. Unpriced usage is marked for provider review. Local infrastructure costs are excluded.

## Verify

Run npm run validate, npm run build, npm run typecheck, npm run lint and npm test. Use npm run e2e for the existing library with STUDIO_PASSWORD unset. Run npm run e2e:studio against the production build for isolated test data and a temporary password on port 3211. Set FFMPEG_PATH to include video in the latter check. Both browser suites honor CHROMIUM_PATH.

Run `npm run test:audit` to check Lighthouse on a temporary local test fixture. Provider tests use synthetic responses and do not make live billable calls.

# Deploying Studio on a small VPS

**Vercel is not supported for Studio.** Studio keeps its data in a SQLite file (`node:sqlite`) on a persistent disk and runs a second long-lived process (the worker). Serverless platforms have neither. Use one small VPS (1 vCPU, 1–2 GB RAM, 10 GB disk is enough) with Docker, or run the two commands by hand under systemd.

Nothing in this repository deploys anything for you. Every command below is for you to run on your own server.

## 1. What runs

| Process | Command | Job |
|---|---|---|
| `studio` | `npm start` (container default) | Dashboard, `/p/*` pitch pages, `/u/*` unsubscribe, webhooks, `/api/health` |
| `worker` | `npm run studio:worker` | Schedules sequence steps, sends approved email, polls the optional inbox |

Both share one data folder (`STUDIO_DIR`, `/data` in the container) holding `studio.sqlite` and `backups/`. Run **one** of each; the worker takes a lease so a second copy skips its tick.

## 2. First start

```sh
cp .env.example .env        # edit it: strong STUDIO_PASSWORD (16+ chars) and STUDIO_ORIGIN (your https address)
docker compose up -d --build
docker compose ps           # studio should become "healthy"
curl -s http://127.0.0.1:3000/api/health   # {"status":"ok","schema":N,"worker":"idle|active"}
```

The container refuses to start with a missing or short `STUDIO_PASSWORD`. To try the dashboard with fake leads, set `STUDIO_SEED_COUNT=25` in `.env` before the very first start; seeding only happens into an empty database. Do not seed a production database: use a throwaway volume.

Sign in with user `owner` and your `STUDIO_PASSWORD`. Email stays in **mock mode** (nothing is delivered) until you configure a provider and switch real sending on in Settings.

## 3. HTTPS and reverse proxy (required)

Sign-in uses HTTP Basic auth, which must only travel over HTTPS. The compose file publishes the app on `127.0.0.1:3000` only, so the proxy on the same host is the single way in. Do not open port 3000 in the firewall; allow 80/443 (and SSH) only.

Caddy (automatic certificates):

```
studio.example.com {
    reverse_proxy 127.0.0.1:3000
    request_body { max_size 8MB }
}
```

nginx (after you have a certificate, e.g. from certbot):

```
server {
  listen 443 ssl;
  server_name studio.example.com;
  client_max_body_size 8m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;   # overwrite, never append client-supplied values
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Then in `.env`: `STUDIO_ORIGIN=https://studio.example.com`, `STUDIO_TRUST_PROXY=1`, and once HTTPS works `STUDIO_HTTPS=1` (adds `Strict-Transport-Security`). `STUDIO_TRUST_PROXY=1` makes rate limits per visitor using the address your proxy appended; set it only when the app is unreachable except through that proxy, otherwise visitors could spoof their address.

## 4. What the hardening does

- **Owner routes** (`/studio`, `/api/studio/*`): Basic auth, `owner` + `STUDIO_PASSWORD` (16+ chars), constant-time compare. 10 wrong attempts from one address in 15 minutes lock that address out (429, even for the right password) for the rest of the window. Tune with `STUDIO_RATE_AUTH_FAIL`. No cookies are used, so there are no cookie flags or session fixation to manage.
- **CSRF**: every owner mutation requires an `Origin` equal to the site's host or `STUDIO_ORIGIN`; `Sec-Fetch-Site: cross-site|same-site` is refused.
- **Public routes** (authorised by an unguessable token or HMAC, not by login): `/p/<token>`, `/u/<token>`, `/api/studio/webhooks/resend|whatsapp`, `/api/health`. The first three are rate limited per address (defaults 180, 30 and 600 requests/min). The unsubscribe page only changes state on POST, so link scanners cannot opt anyone out. Webhook bodies are capped at the read, signature checked, and are off without a secret.
- **Headers on every response**: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `noindex` on Studio and public pitch routes, a baseline CSP on `/studio`, and HSTS over HTTPS.
- **Request size limits**: JSON routes 20 KB – 6 MB depending on the route, pitch forms 5 MB, webhooks 1 MB (checked while reading, not only from `Content-Length`).
- **Errors and logs**: API errors hide SQLite, file, ffmpeg and network details and redact secrets; the worker redacts before logging. Secrets are read only from the environment and never returned by an API. Email header fields strip control characters (no header injection); audit fetches only pin public IPv4 addresses (no SSRF to private ranges).
- **Container**: non-root user, all capabilities dropped, `no-new-privileges`, data only in the `studio-data` volume.

`/api/health` returns only `status`, `schema` and `worker`. `degraded` means the database schema is behind the code (restart to migrate). A 503 means the database cannot be opened.

## 5. Backups and restore

Backups are SQLite snapshots (`VACUUM INTO`) in `/data/backups` (mode 0600). They contain personal data and the pitch/unsubscribe tokens: treat them like the database.

Daily backup, keeping 14, from the host's crontab (`crontab -e`):

```
17 3 * * *  cd /srv/designvault && docker compose exec -T studio npm run studio:backup -- --keep 14 >> /var/log/studio-backup.log 2>&1
```

Copy them off the server too (a backup on the same disk is lost with the disk), for example nightly with `rsync`/`rclone` of the volume's `backups` folder to storage you control. Encrypt the copy (for instance `age` or your storage provider's encryption) because the files are not encrypted. Settings → Backup also downloads a snapshot by hand.

Restore (rehearse this once on a spare copy before you need it):

```sh
docker compose stop studio worker
docker compose run --rm --no-deps studio npm run studio:restore -- /data/backups/<file>.sqlite            # checks only, changes nothing
docker compose run --rm --no-deps studio npm run studio:restore -- /data/backups/<file>.sqlite --confirm  # replaces; the old database is saved as a pre-restore backup
docker compose up -d
```

## 6. Updating

```sh
git pull && docker compose build && docker compose up -d
```

Opening an older database upgrades it in place and first writes a backup. Take a manual backup before upgrading anyway.

## 7. Without Docker

Node 24 is required. `npm ci && npm run build`, then run `npm start -- -H 127.0.0.1` and `npm run studio:worker` as two systemd services with `EnvironmentFile=` pointing at a root-only `.env` and `STUDIO_DIR` on a persistent path.

## 8. Checklist before sending real email

- [ ] HTTPS works, `STUDIO_ORIGIN` is the https address, port 3000 is not public
- [ ] `STUDIO_PASSWORD` is long and unique; `.env` is mode 600 and not in git
- [ ] `curl https://studio.example.com/api/health` says `ok`
- [ ] Sender identity and postal address set in Settings; send a test email to yourself
- [ ] Daily backup cron runs, an off-server copy exists, and a restore was rehearsed
- [ ] SPF/DKIM/DMARC set for the sending domain with your mail provider

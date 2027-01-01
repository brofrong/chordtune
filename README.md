# ChordTune

Tuner and chord sheets for guitar players: web (Next.js) plus iOS/Android (Capacitor).

- `apps/web` — Next.js 16, Tailwind v4, shadcn/ui, next-intl (ru/en), Capacitor projects in `ios/` and `android/`
- `apps/api` — Hono + tRPC + Better Auth + Drizzle ORM 1.0 on Bun
- `packages/audio` — pitch detection, chord detection, tunings, AudioWorklet capture and analysis worker
- `docs/plans` — design and roadmap

## Setup

```sh
bun install
cp .env.example .env
bun run db:up                 # Postgres in Docker
bun run dev                   # web on :3000, api on :4000
```

The API applies database migrations on start and generates its auth secret on first start, keeping
it in the `app_config` table.

Artist photos come from Deezer and descriptions from Wikipedia, fetched when an artist is
created; `bun run --cwd apps/api artists:link` links artists created before that. Accounts listed
in `ADMIN_EMAILS` can fix an artist's links from its page.

## Sign-in

No passwords: Yandex, VK, Google, Telegram, passkeys and a code by email. Each provider turns on when
its keys are in the environment (see `.env.example`).

| Provider | Where                                                                  | Callback / setting                                           |
| -------- | ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| Yandex   | oauth.yandex.ru → new app, web services, access to email and avatar    | `https://<domain>/api/auth/callback/yandex`                  |
| VK       | id.vk.com → app type «Web»                                             | trusted redirect URL `https://<domain>/api/auth/callback/vk` |
| Google   | Google Cloud Console → OAuth consent screen → Credentials → Web client | `https://<domain>/api/auth/callback/google`                  |
| Telegram | @BotFather → `/newbot`, then `/setdomain`                              | your domain                                                  |

Email codes need an SMTP provider (`SMTP_URL`, `MAIL_FROM`) and SPF, DKIM and DMARC records for the
sender's domain, or Mail.ru and Gmail will treat the codes as spam. Without `SMTP_URL` the codes go to
the log in development and fail to send in production.

Upgrading from the password version: former password users now sign in by email code, so configure
SMTP before deploying. `REVIEW_EMAIL`/`REVIEW_CODE` let a store reviewer in with a fixed code — set them
only for the duration of a review.

The mobile apps sign in through the system browser and come back by the `app.chordtune://auth` deep
link. Passkeys in the apps also need `APPLE_TEAM_ID` (iOS, paid Apple Developer account) and
`ANDROID_CERT_SHA256` (the release key; the release workflow prints it); the server then serves
`/.well-known/apple-app-site-association` and `assetlinks.json`. iOS passkeys are opt-in: in Xcode,
select the App target → Signing & Capabilities → "+ Capability" → Associated Domains, then replace
the placeholder host in `apps/web/ios/App/App/App.entitlements` with the real domain (see the
comment there — a free personal Apple team cannot sign this capability at all).

## Import

`/songs/import` makes a song out of a link or a file:

- MIDI and Guitar Pro (3 to 8) are read in the browser, nothing is uploaded. Guitar Pro needs
  [alphaTab](https://alphatab.net) (MPL-2.0, used unmodified), about 320 KB gzipped, loaded only when
  such a file is picked.
- YouTube links and recordings go through the API to the transcriber (`apps/transcriber`, see
  [below](#transcriber-on-its-own-server)). Set `TRANSCRIBER_URL` and, unless it is on the same
  machine, `TRANSCRIBER_TOKEN`; without them the page takes only MIDI and Guitar Pro. A user may have
  two transcriptions at a time and twenty a day.
- Uploads are up to 200 MB: a reverse proxy in front of the app has to let them through.

The song is public. The recording and its stems are served only to the one who brought them.

## Checks

```sh
bun lint
bun fmt --check
bun check -b                  # needs `bunx next typegen` in apps/web once
bun run test
```

## Mobile

```sh
cd apps/web
bun run cap:sync              # static export into out/ and copy into the native projects
bun run cap:ios               # open Xcode
bun run cap:android           # open Android Studio (uses its bundled JDK 21)
```

The web build uses SSR; `BUILD_TARGET=capacitor` switches Next.js to `output: 'export'`, so code shared by
both builds must not rely on proxy, route handlers, cookies or request headers.

## Docker

One image runs both the API and the web app; only port 3000 is exposed and Next forwards
`/trpc` and `/api/auth` to the API inside the container. Put it behind a reverse proxy that sets
`X-Forwarded-For`, so auth rate limiting sees client addresses.

The image holds a single executable, compiled ahead of time with `bun compile --trim`
(`build:bin` in `apps/api`), and no Bun, Node, `node_modules` or shell.

```sh
docker build --build-arg PUBLIC_URL=https://your.domain -t chordtune .
docker run -p 3000:3000 \
  -e DATABASE_URL=postgres://… -e BETTER_AUTH_URL=https://your.domain \
  -e WEB_ORIGINS=https://your.domain,capacitor://localhost,https://localhost \
  -e MEILI_URL=http://… -e MEILI_KEY=… chordtune
```

With `PUBLIC_URL` the image also carries the mobile bundle of its commit at
`/mobile/update.json` and `/mobile/<version>.zip`; without it there are no live updates.

## Deploy

`deploy/` runs the published image with Postgres and Meilisearch. The app listens on
`127.0.0.1:3000` for a reverse proxy on the host, which serves the domain over HTTPS and sets
`X-Forwarded-For` to the client address. Copy the directory to the server and:

```sh
cp .env.example .env          # domain, image version, passwords
docker compose up -d
docker compose exec app /chordtune reindex      # rebuild search from Postgres
docker compose exec app /chordtune link-artists # once: photos and descriptions for existing artists
```

### Upgrading Postgres

A new major version does not open the old one's files: over a Postgres 18 volume the `postgres:19`
container stops with an error and leaves the data alone. Move the data with a dump, in the directory
of `compose.yml`, **before** changing the image:

```sh
docker compose stop app
docker compose exec -T postgres pg_dump -U chordtune -Fc chordtune > before-19.dump
# now set `image: postgres:19` in compose.yml
docker compose stop postgres
docker compose run --rm --entrypoint sh postgres -c 'cd /var/lib/postgresql && mkdir old && mv 18 old/'
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U chordtune -d chordtune < before-19.dump
docker compose up -d
```

To go back, stop Postgres, remove `19`, move `old/18` back and restore the old image tag. Delete
`old` once the site has run on the new version for a while. The development database
(`docker-compose.yml` in the root) moves the same way, or start it afresh with
`docker compose down -v`.

### Transcriber on its own server

Turning recordings into songs needs a GPU (or patience), so [`apps/transcriber`](apps/transcriber)
usually runs on another machine. On that machine, with the NVIDIA driver and
nvidia-container-toolkit (leave out `--gpus all` and add `--build-arg DEVICE=cpu` without a GPU):

```sh
git clone https://github.com/brofrong/chordtune && cd chordtune
docker build -t transcriber apps/transcriber
docker run -d --name transcriber --restart unless-stopped --gpus all \
  -p 10.0.0.2:4100:4100 -v transcriber:/data \
  -e TRANSCRIBER_TOKEN="$(openssl rand -hex 24 | tee transcriber-token)" transcriber
curl http://10.0.0.2:4100/health   # {"ok":true}
```

Then put the address and the token from `transcriber-token` into `deploy/.env` and run
`docker compose up -d` there:

```sh
TRANSCRIBER_URL=http://10.0.0.2:4100
TRANSCRIBER_TOKEN=…
```

- `10.0.0.2` stands for an address only the app's server can reach (WireGuard, Tailscale, a private
  network): over plain HTTP the token and the recordings travel in the open. On a public address put
  HTTPS in front of it, with bodies of 200 MB allowed.
- On the same machine `127.0.0.1` does not work: inside the app's container it is the container.
  Use the address of the Docker bridge, usually `172.17.0.1`, in both places.
- The first job downloads about 4 GB of models into the volume. Every finished song keeps its
  recording and stems there, about 20 MB, until its owner removes it from the import page: nothing
  is deleted by age, so watch the disk.
- When it is away the site works on: links wait for it for half an hour, uploads are refused.
- The image was built and run without a GPU only; CUDA is untested so far.

## Release

```sh
bun run release               # pick patch/minor/major, commit, tag and push
```

A pushed `v*` tag runs `.github/workflows/release.yml`: checks, then the Docker image
`ghcr.io/brofrong/chordtune:<version>` and a signed APK on the GitHub Release. One-time setup:
`scripts/android-keystore.sh` creates the release key and prints the `gh secret set` commands, and
the `PUBLIC_URL` repository variable is the address the Android app talks to.

With the `ARCANE_WEBHOOK_URL` secret set to an Arcane "redeploy project" webhook, the `docker` job
then tells Arcane to pull the new image and restart the `deploy/` project, which must run
`CHORDTUNE_VERSION=latest`.

Installed apps follow the server: once it runs the new image, they download its mobile bundle on
their next start or return to the foreground, offer a restart and otherwise switch when sent to
the background. A bundle that fails to start is rolled back and not tried again. When the native
layer changed (Capacitor plugins, `capacitor.config.ts`, `AndroidManifest.xml`), apps get no
bundle and offer the new APK instead.

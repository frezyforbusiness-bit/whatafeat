# Go live on Railway

One Railway project holds everything: the app (built from the `Dockerfile`), a
Postgres database and a storage bucket. Trades work; paid feats stay off until
[STRIPE_TEST_MATRIX.md](./STRIPE_TEST_MATRIX.md) is green and
[PAID_LIVE_RUNBOOK.md](./PAID_LIVE_RUNBOOK.md) is followed.

## 1. Railway project

1. New Project → Deploy from GitHub repo → `whatafeat`, branch `main`. The first
   deploy stops and lists the missing settings: that is expected.
2. In the same project: Create → Database → PostgreSQL.
3. In the same project: Create → Bucket. Pick a region near your users.
4. App service → Settings → Networking → Generate Domain. Use port `3000` if asked.

## 2. Google sign-in

Google Cloud → APIs & Services → Credentials → Create credentials → OAuth client
ID → Web application. Authorized redirect URI:

`https://<your-domain>/api/auth/callback/google`

While the consent screen is in "Testing", only the test users listed there can
sign in. Publish it to let anyone in; the app only asks for name and email.

## 3. Variables of the app service

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `BUCKET` | `${{Bucket.BUCKET}}` |
| `ENDPOINT` | `${{Bucket.ENDPOINT}}` |
| `REGION` | `${{Bucket.REGION}}` |
| `ACCESS_KEY_ID` | `${{Bucket.ACCESS_KEY_ID}}` |
| `SECRET_ACCESS_KEY` | `${{Bucket.SECRET_ACCESS_KEY}}` |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | from Google |
| `AUTH_SECRET` | a random string of 32 characters or more |

`Postgres` and `Bucket` are the names shown on the project canvas: change them if
yours differ. The bucket's Credentials tab → Add to Service (AWS SDK) also works.

Optional: `NEXT_PUBLIC_APP_URL` for a custom domain (`https://…`), `SENTRY_DSN`,
`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` for rate limits. Leave
`NEXT_PUBLIC_DEMO` out: the image is the real app unless it is set to `1`.

Each start applies pending migrations. If a setting is missing or a migration
fails, the log says why. Never run `npm run db:push` against production.

## 4. First test, with two Google accounts

- [ ] Home and artists are empty: no demo artists
- [ ] A and B sign in and publish their page, each with a photo and a demo
- [ ] The demo plays, also on an iPhone
- [ ] A asks B for a trade → B accepts
- [ ] Both upload files; one asks for changes; both accept → done
- [ ] Both download the other's files; a signed-out visitor cannot
- [ ] A leaves a review; it shows on B's page when signed out
- [ ] Paid feats are not offered

## Backups

Turn on backups for the Postgres volume in Railway before real artists join.

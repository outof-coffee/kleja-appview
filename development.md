# Running locally

You need Node.js 24, npm, Postgres and Tap.

The [kleja-app](https://github.com/outof-coffee/kleja-app) repo must be checked out next to this one, in a folder named
`kleja-app`. The build reads its lexicons.

## Database

Create a database and a `kleja` schema in it. The tables are created when the
indexer starts.

```bash
createdb appview
```

```bash
psql -d appview -c 'CREATE SCHEMA kleja;'
```

## Tap

Run Tap against a relay with these settings:

```
TAP_RELAY_URL=<your relay URL>
TAP_BIND=127.0.0.1:2480
TAP_ADMIN_PASSWORD=<a password>
TAP_SIGNAL_COLLECTION=app.kleja.profile
TAP_COLLECTION_FILTERS=app.kleja.*,site.standard.publication,app.bsky.graph.verification
```

## Configure

```bash
cp appview.env.example .env
```

Set `DATABASE_URL`, and set `TAP_ADMIN_PASSWORD` to the same password Tap uses.
`SITE_URL`, `API_URL`, `LABELER_URL`, and `EXCLUDED_LABEL` (an empty string literal disables label exclusion) are configured in `.env` as well.
Do not commit `.env`.

## Run

```bash
npm ci
```

```bash
npm run build
```

Start the indexer:

```bash
node --env-file=.env build/store.js
```

In a second terminal, start the API on `http://127.0.0.1:8787`:

```bash
node --env-file=.env build/api.js
```

## Tests

With Node.js 24 and the sibling `kleja-app` checkout described above, run the test suite from the
`kleja-appview` directory:

```bash
npm ci
npm test
```

The test command generates the lexicon bindings, compiles the TypeScript, and runs the HTTP route
tests with Node's test runner. The tests start a local HTTP server with fixture data, so they can
run without configuring Postgres, Tap, a relay, or an environment file.

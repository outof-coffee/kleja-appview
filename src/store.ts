import { readFile } from 'node:fs/promises'
import { lexStringify } from '@atproto/lex'
import { decodeAll } from '@atproto/lex-cbor'
import { SimpleIndexer, Tap } from '@atproto/tap'
import { websocket } from '@atproto/ws-client'
import pg from 'pg'
import { env, LABELER, profileUrl } from './config.js'
import * as app from './lexicons/app.js'

const db = new pg.Pool({ connectionString: env('DATABASE_URL') })
await db.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'))

const tap = new Tap(env('TAP_URL'), { adminPassword: env('TAP_ADMIN_PASSWORD') })
const indexer = new SimpleIndexer()
const verifierDid = env('VERIFIER_DID')

indexer.record(async ({ action, did, collection, rkey, record }) => {
  if (collection === app.kleja.profile.$type && rkey === 'self') {
    if (action !== 'delete' && app.kleja.profile.$safeValidate(record).success) {
      await db.query(
        'INSERT INTO kleja.profile (did, record) VALUES ($1, $2) ON CONFLICT (did) DO UPDATE SET record = excluded.record',
        [did, lexStringify(record!)],
      )
    } else {
      await db.query('DELETE FROM kleja.profile WHERE did = $1', [did])
    }
  } else if (collection === app.kleja.request.$type) {
    if (action !== 'delete' && app.kleja.request.$safeValidate(record).success) {
      await db.query(
        'INSERT INTO kleja.request (did, rkey, record) VALUES ($1, $2, $3) ON CONFLICT (did, rkey) DO UPDATE SET record = excluded.record',
        [did, rkey, lexStringify(record!)],
      )
    } else {
      await db.query('DELETE FROM kleja.request WHERE did = $1 AND rkey = $2', [did, rkey])
    }
  } else if (collection === 'site.standard.publication') {
    if (action !== 'delete' && record?.url === profileUrl(did)) {
      await db.query(
        'INSERT INTO kleja.publication (did, rkey, record) VALUES ($1, $2, $3) ON CONFLICT (did) DO UPDATE SET rkey = excluded.rkey, record = excluded.record',
        [did, rkey, lexStringify(record)],
      )
    } else {
      const { rowCount } = await db.query('DELETE FROM kleja.publication WHERE did = $1 AND rkey = $2', [did, rkey])
      if (!rowCount) return
    }
  } else if (collection === app.bsky.graph.verification.$type && did === verifierDid) {
    if (action !== 'delete' && app.bsky.graph.verification.$safeValidate(record).success) {
      await db.query(
        'INSERT INTO kleja.verification (rkey, record) VALUES ($1, $2) ON CONFLICT (rkey) DO UPDATE SET record = excluded.record',
        [rkey, lexStringify(record!)],
      )
    } else {
      await db.query('DELETE FROM kleja.verification WHERE rkey = $1', [rkey])
    }
  } else {
    return
  }
  console.log(`${action} at://${did}/${collection}/${rkey}`)
})

indexer.error((error) => console.error(error))

type Header = { op: number; t?: string }
type Body = { seq: number; labels: { uri: string; val: string; neg?: boolean; exp?: string }[] }

async function followLabels() {
  const url = async () => {
    const { rows } = await db.query('SELECT seq FROM kleja.label_cursor')
    return `${LABELER}/xrpc/com.atproto.label.subscribeLabels?cursor=${rows[0]?.seq ?? 0}`
  }
  for await (const message of websocket<'binary'>(url, { dataMode: 'binary', heartbeat: {} })) {
    const [header, body] = [...decodeAll(message)] as unknown as [Header, Body]
    if (header.op !== 1) throw new Error(`label stream error: ${JSON.stringify(body)}`)
    if (header.t !== '#labels') continue
    for (const { uri, val, neg, exp } of body.labels) {
      if (val !== 'rotten-bean' || !uri.startsWith('did:')) continue
      if (neg) {
        await db.query('DELETE FROM kleja.rotten WHERE did = $1', [uri])
      } else {
        await db.query(
          'INSERT INTO kleja.rotten (did, exp) VALUES ($1, $2) ON CONFLICT (did) DO UPDATE SET exp = excluded.exp',
          [uri, exp ?? null],
        )
      }
      console.log(`${neg ? 'unlabel' : 'label'} ${uri} ${val}`)
    }
    await db.query(
      'INSERT INTO kleja.label_cursor (seq) VALUES ($1) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq',
      [body.seq],
    )
  }
}

followLabels().then(
  () => process.exit(1),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)

await tap.channel(indexer).start()
process.exit(1)

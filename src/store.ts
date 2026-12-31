import { readFile } from 'node:fs/promises'
import { decodeAll } from '@atproto/lex-cbor'
import { SimpleIndexer, Tap } from '@atproto/tap'
import { websocket } from '@atproto/ws-client'
import pg from 'pg'
import { env, loadConfig } from './config.js'
import { Indexer, type LabelEntry } from './indexer.js'

const config = loadConfig()
const db = new pg.Pool({ connectionString: env('DATABASE_URL') })
await db.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'))

const tap = new Tap(env('TAP_URL'), { adminPassword: env('TAP_ADMIN_PASSWORD') })
const indexer = new Indexer(db, {
  siteUrl: config.siteUrl,
  verifierDid: env('VERIFIER_DID'),
  excludedLabel: config.excludedLabel,
})

const stream = new SimpleIndexer()
stream.record(async (event) => {
  const indexed = await indexer.handleRecord({
    action: event.action,
    did: event.did,
    collection: event.collection,
    rkey: event.rkey,
    record: event.record as import('@atproto/lex').LexMap | undefined,
  })
  if (indexed) console.log(`${event.action} at://${event.did}/${event.collection}/${event.rkey}`)
})
stream.error((error) => console.error(error))

type Header = { op: number; t?: string }
type Body = { seq: number; labels: LabelEntry[] }

async function followLabels() {
  const url = async () => {
    const { rows } = await db.query<{ seq: string }>('SELECT seq FROM kleja.label_cursor')
    return `${config.labelerUrl}/xrpc/com.atproto.label.subscribeLabels?cursor=${rows[0]?.seq ?? 0}`
  }
  for await (const message of websocket<'binary'>(url, { dataMode: 'binary', heartbeat: {} })) {
    const [header, body] = [...decodeAll(message)] as unknown as [Header, Body]
    if (header.op !== 1) throw new Error(`label stream error: ${JSON.stringify(body)}`)
    if (header.t !== '#labels') continue
    for (const line of await indexer.handleLabels(body.seq, body.labels)) {
      console.log(line)
    }
  }
}

if (config.excludedLabel) {
  followLabels().then(
    () => process.exit(1),
    (error) => {
      console.error(error)
      process.exit(1)
    },
  )
}

await tap.channel(stream).start()
process.exit(1)

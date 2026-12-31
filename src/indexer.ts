import { type LexMap, lexStringify } from '@atproto/lex'
import { legacyProfileUrl, profileUrl } from './config.js'
import * as app from './lexicons/app.js'

export interface Db {
  query<R = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>
}

export interface RecordEvent {
  action: 'create' | 'update' | 'delete'
  did: string
  collection: string
  rkey: string
  record?: LexMap
}

export interface LabelEntry {
  uri: string
  val: string
  neg?: boolean
  exp?: string
}

export interface IndexerOptions {
  siteUrl: string
  verifierDid: string
  excludedLabel: string
}

export class Indexer {
  readonly #db: Db
  readonly #siteUrl: string
  readonly #verifierDid: string
  readonly #excludedLabel: string

  constructor(db: Db, options: IndexerOptions) {
    this.#db = db
    this.#siteUrl = options.siteUrl
    this.#verifierDid = options.verifierDid
    this.#excludedLabel = options.excludedLabel
  }

  async handleRecord({ action, did, collection, rkey, record }: RecordEvent): Promise<boolean> {
    if (collection === app.kleja.profile.$type && rkey === 'self') {
      if (action !== 'delete' && app.kleja.profile.$safeValidate(record).success) {
        await this.#db.query(
          'INSERT INTO kleja.profile (did, record) VALUES ($1, $2) ON CONFLICT (did) DO UPDATE SET record = excluded.record',
          [did, lexStringify(record!)],
        )
      } else {
        await this.#db.query('DELETE FROM kleja.profile WHERE did = $1', [did])
      }
      return true
    }

    if (collection === app.kleja.request.$type) {
      if (action !== 'delete' && app.kleja.request.$safeValidate(record).success) {
        await this.#db.query(
          'INSERT INTO kleja.request (did, rkey, record) VALUES ($1, $2, $3) ON CONFLICT (did, rkey) DO UPDATE SET record = excluded.record',
          [did, rkey, lexStringify(record!)],
        )
      } else {
        await this.#db.query('DELETE FROM kleja.request WHERE did = $1 AND rkey = $2', [did, rkey])
      }
      return true
    }

    if (collection === 'site.standard.publication') {
      const url = record?.url
      const matchesProfile =
        url === profileUrl(this.#siteUrl, did) || url === legacyProfileUrl(this.#siteUrl, did)
      if (action !== 'delete' && record && matchesProfile) {
        await this.#db.query(
          'INSERT INTO kleja.publication (did, rkey, record) VALUES ($1, $2, $3) ON CONFLICT (did) DO UPDATE SET rkey = excluded.rkey, record = excluded.record',
          [did, rkey, lexStringify(record)],
        )
        return true
      }
      const { rowCount } = await this.#db.query(
        'DELETE FROM kleja.publication WHERE did = $1 AND rkey = $2',
        [did, rkey],
      )
      return Boolean(rowCount)
    }

    if (collection === app.bsky.graph.verification.$type && did === this.#verifierDid) {
      if (action !== 'delete' && app.bsky.graph.verification.$safeValidate(record).success) {
        await this.#db.query(
          'INSERT INTO kleja.verification (rkey, record) VALUES ($1, $2) ON CONFLICT (rkey) DO UPDATE SET record = excluded.record',
          [rkey, lexStringify(record!)],
        )
      } else {
        await this.#db.query('DELETE FROM kleja.verification WHERE rkey = $1', [rkey])
      }
      return true
    }

    return false
  }

  async handleLabels(seq: number, labels: LabelEntry[]): Promise<string[]> {
    if (!this.#excludedLabel) return []
    const changes: string[] = []
    for (const { uri, val, neg, exp } of labels) {
      if (val !== this.#excludedLabel || !uri.startsWith('did:')) continue
      if (neg) {
        await this.#db.query('DELETE FROM kleja.rotten WHERE did = $1', [uri])
      } else {
        await this.#db.query(
          'INSERT INTO kleja.rotten (did, exp) VALUES ($1, $2) ON CONFLICT (did) DO UPDATE SET exp = excluded.exp',
          [uri, exp ?? null],
        )
      }
      changes.push(`${neg ? 'unlabel' : 'label'} ${uri} ${val}`)
    }
    await this.#db.query(
      'INSERT INTO kleja.label_cursor (seq) VALUES ($1) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq',
      [seq],
    )
    return changes
  }
}

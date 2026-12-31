import { type JsonValue, jsonToLex, l } from '@atproto/lex'
import { Tap } from '@atproto/tap'
import pg from 'pg'
import { env, loadConfig } from './config.js'
import * as app from './lexicons/app.js'
import type { ProfileView } from './lexicons/app/kleja/getProfile.defs.js'
import type { RequestView } from './lexicons/app/kleja/listRequests.defs.js'
import type * as KlejaProfile from './lexicons/app/kleja/profile.defs.js'
import type * as KlejaRequest from './lexicons/app/kleja/request.defs.js'
import type { Data } from './routes.js'

interface RequestRow {
  did: l.DidString
  uri: l.AtUriString
  verified: boolean
  request: JsonValue
  profile: JsonValue
}

interface ProfileRow {
  record: JsonValue
  verified: boolean
  publication_rkey: string | null
}

export class AppData implements Data {
  readonly #db: pg.Pool
  readonly #tap: Tap
  readonly #excludeLabeled: boolean

  constructor(db: pg.Pool, tap: Tap, excludedLabel: string) {
    this.#db = db
    this.#tap = tap
    this.#excludeLabeled = excludedLabel.length > 0
  }

  async #resolveHandle(did: l.DidString): Promise<l.HandleString | undefined> {
    try {
      const { handle } = await this.#tap.getRepoInfo(did)
      return handle && l.isHandleString(handle) ? handle : undefined
    } catch (error) {
      console.error(error)
      return undefined
    }
  }

  async #toRequestView(row: RequestRow): Promise<RequestView> {
    const handle = await this.#resolveHandle(row.did)
    return {
      did: row.did,
      uri: row.uri,
      ...(handle && { handle }),
      verified: row.verified,
      request: jsonToLex(row.request) as unknown as KlejaRequest.Main,
      profile: jsonToLex(row.profile) as unknown as KlejaProfile.Main,
    }
  }

  async openRequests(did?: l.DidString): Promise<RequestView[]> {
    const { rows } = await this.#db.query<RequestRow>(
      `SELECT r.did,
              'at://' || r.did || '/' || $1 || '/' || r.rkey AS uri,
              EXISTS (
                SELECT 1 FROM kleja.verification v WHERE v.record->>'subject' = r.did
              ) AS verified,
              r.record AS request,
              p.record AS profile
         FROM kleja.request r
         JOIN kleja.profile p ON p.did = r.did
        WHERE (r.record->>'open')::boolean
          AND ($2::text IS NULL OR r.did = $2)
          AND (
            NOT $3::boolean OR NOT EXISTS (
              SELECT 1 FROM kleja.rotten x WHERE x.did = r.did AND (x.exp IS NULL OR x.exp > now())
            )
          )
        ORDER BY (r.record->>'createdAt')::timestamptz DESC
        LIMIT 50`,
      [app.kleja.request.$type, did ?? null, this.#excludeLabeled],
    )
    return Promise.all(rows.map((row) => this.#toRequestView(row)))
  }

  async request(did: l.DidString, rkey: l.RecordKeyString): Promise<RequestView | undefined> {
    const { rows } = await this.#db.query<RequestRow>(
      `SELECT r.did,
              'at://' || r.did || '/' || $1 || '/' || r.rkey AS uri,
              EXISTS (
                SELECT 1 FROM kleja.verification v WHERE v.record->>'subject' = r.did
              ) AS verified,
              r.record AS request,
              p.record AS profile
         FROM kleja.request r
         JOIN kleja.profile p ON p.did = r.did
        WHERE r.did = $2
          AND r.rkey = $3
          AND (
            NOT $4::boolean OR NOT EXISTS (
              SELECT 1 FROM kleja.rotten x WHERE x.did = r.did AND (x.exp IS NULL OR x.exp > now())
            )
          )`,
      [app.kleja.request.$type, did, rkey, this.#excludeLabeled],
    )
    const row = rows[0]
    return row ? this.#toRequestView(row) : undefined
  }

  async profile(did: l.DidString): Promise<ProfileView | undefined> {
    const { rows } = await this.#db.query<ProfileRow>(
      `SELECT p.record,
              EXISTS (
                SELECT 1 FROM kleja.verification v WHERE v.record->>'subject' = p.did
              ) AS verified,
              pub.rkey AS publication_rkey
         FROM kleja.profile p
         LEFT JOIN kleja.publication pub ON pub.did = p.did
        WHERE p.did = $1
          AND (
            NOT $2::boolean OR NOT EXISTS (
              SELECT 1 FROM kleja.rotten x WHERE x.did = p.did AND (x.exp IS NULL OR x.exp > now())
            )
          )`,
      [did, this.#excludeLabeled],
    )
    const row = rows[0]
    if (!row) return undefined
    const handle = await this.#resolveHandle(did)
    const publication = row.publication_rkey
      ? (`at://${did}/site.standard.publication/${row.publication_rkey}` as l.AtUriString)
      : undefined
    return {
      did,
      ...(handle && { handle }),
      verified: row.verified,
      ...(publication && { publication }),
      profile: jsonToLex(row.record) as unknown as KlejaProfile.Main,
    }
  }

  async blob(did: l.DidString, cid: string): Promise<Uint8Array | undefined> {
    if (this.#excludeLabeled) {
      const { rows } = await this.#db.query(
        'SELECT 1 FROM kleja.rotten x WHERE x.did = $1 AND (x.exp IS NULL OR x.exp > now())',
        [did],
      )
      if (rows.length > 0) return undefined
    }
    const document = await this.#tap.resolveDid(did)
    const endpoint = document?.service?.find((service) => service.id.endsWith('#atproto_pds'))?.serviceEndpoint
    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return undefined
    const url = new URL('/xrpc/com.atproto.sync.getBlob', endpoint)
    url.searchParams.set('did', did)
    url.searchParams.set('cid', cid)
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) return undefined
    const body = new Uint8Array(await response.arrayBuffer())
    return body.length <= 1_000_000 ? body : undefined
  }
}

export function createData(): Data {
  const config = loadConfig()
  const db = new pg.Pool({ connectionString: env('DATABASE_URL') })
  const tap = new Tap(env('TAP_URL'), { adminPassword: env('TAP_ADMIN_PASSWORD') })
  return new AppData(db, tap, config.excludedLabel)
}

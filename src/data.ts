import { Tap } from '@atproto/tap'
import pg from 'pg'
import { env } from './config.js'
import * as app from './lexicons/app.js'
import type { Data } from './routes.js'

export function createData(): Data {
  const db = new pg.Pool({ connectionString: env('DATABASE_URL') })
  const tap = new Tap(env('TAP_URL'), { adminPassword: env('TAP_ADMIN_PASSWORD') })

  return {
    async openRequests(did) {
      // The two AND clauses have the following effect, respectively:
      // 1. if DID is null OR it matches the r.did value
      // 2. if user has an unexpired rotten bean label - TODO: migrate this to config
      const { rows } = await db.query(
        `SELECT r.did,
                'at://' || r.did || '/' || $1 || '/' || r.rkey AS uri,
                r.record AS request,
                p.record AS profile
           FROM kleja.request r
           JOIN kleja.profile p ON p.did = r.did
          WHERE (r.record->>'open')::boolean
            AND ($2::text IS NULL OR r.did = $2)
            AND NOT EXISTS (
              SELECT 1 FROM kleja.rotten x WHERE x.did = r.did AND (x.exp IS NULL OR x.exp > now())
            )
          ORDER BY (r.record->>'createdAt')::timestamptz DESC
          LIMIT 50`,
        [app.kleja.request.$type, did ?? null],
      )
      return Promise.all(
        rows.map(async (row) => {
          try {
            const { handle } = await tap.getRepoInfo(row.did)
            return handle ? { ...row, handle } : row
          } catch (error) {
            console.error(error)
            return row
          }
        }),
      )
    },

    async profile(did) {
      const { rows } = await db.query('SELECT record FROM kleja.profile WHERE did = $1', [did])
      return rows[0]?.record
    },

    async publication(did) {
      const { rows } = await db.query('SELECT rkey FROM kleja.publication WHERE did = $1', [did])
      return rows[0] && `at://${did}/site.standard.publication/${rows[0].rkey}`
    },

    async blueskyAvatar(did) {
      try {
        const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile')
        url.searchParams.set('actor', did)
        const response = await fetch(url, { signal: AbortSignal.timeout(3000) })
        if (!response.ok) return undefined
        const { avatar } = (await response.json()) as { avatar?: string }
        return avatar
      } catch (error) {
        console.error(error)
        return undefined
      }
    },

    async blob(did, cid) {
      const document = await tap.resolveDid(did)
      const endpoint = document?.service?.find((service) => service.id.endsWith('#atproto_pds'))?.serviceEndpoint
      if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return undefined
      const url = new URL('/xrpc/com.atproto.sync.getBlob', endpoint)
      url.searchParams.set('did', did)
      url.searchParams.set('cid', cid)
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) return undefined
      const body = new Uint8Array(await response.arrayBuffer())
      return body.length <= 1_000_000 ? body : undefined
    },
  }
}

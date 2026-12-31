import type { RequestListener } from 'node:http'
import { getBlobCidString, getBlobMime, l, lexStringify } from '@atproto/lex'
import { type AppConfig, loadConfig } from './config.js'
import * as app from './lexicons/app.js'
import type { ProfileView } from './lexicons/app/kleja/getProfile.defs.js'
import type { RequestView } from './lexicons/app/kleja/listRequests.defs.js'

export interface Data {
  openRequests(did?: l.DidString): Promise<RequestView[]>
  request(did: l.DidString, rkey: l.RecordKeyString): Promise<RequestView | undefined>
  profile(did: l.DidString): Promise<ProfileView | undefined>
  blob(did: l.DidString, cid: string): Promise<Uint8Array | undefined>
}

export function createHandler(
  data: Data,
  config: Pick<AppConfig, 'siteUrl' | 'apiUrl'> = loadConfig(),
): RequestListener {
  const didDocument = JSON.stringify({
    '@context': ['https://www.w3.org/ns/did/v1'],
    id: `did:web:${new URL(config.apiUrl).host}`,
    service: [{ id: '#kleja_appview', type: 'KlejaAppView', serviceEndpoint: config.apiUrl }],
  })
  const cors = { 'access-control-allow-origin': config.siteUrl }

  return async (req, res) => {
    const send = (status: number, type: string, body: string | Uint8Array, headers: Record<string, string> = {}) =>
      res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...headers }).end(body)
    const notFound = () => send(404, 'text/plain; charset=utf-8', 'not found')
    const fail = (error: string) => send(400, 'application/json', JSON.stringify({ error }), cors)

    try {
      const url = new URL(req.url ?? '/', config.apiUrl)
      const path = decodeURIComponent(url.pathname)

      if (path === '/_health') {
        return void send(200, 'application/json', '{"ok":true}')
      }

      if (path === '/.well-known/did.json') {
        return void send(200, 'application/json', didDocument)
      }

      if (path === `/xrpc/${app.kleja.getProfile.$nsid}`) {
        const params = app.kleja.getProfile.$params.$safeValidate({
          did: url.searchParams.get('did') ?? undefined,
        })
        if (!params.success) return void fail('InvalidRequest')
        const view = await data.profile(params.value.did)
        if (!view) return void fail('ProfileNotFound')
        return void send(200, 'application/json', lexStringify(view), cors)
      }

      if (path === `/xrpc/${app.kleja.getRequest.$nsid}`) {
        const params = app.kleja.getRequest.$params.$safeValidate({
          did: url.searchParams.get('did') ?? undefined,
          rkey: url.searchParams.get('rkey') ?? undefined,
        })
        if (!params.success) return void fail('InvalidRequest')
        const view = await data.request(params.value.did, params.value.rkey)
        if (!view) return void fail('RequestNotFound')
        return void send(200, 'application/json', lexStringify(view), cors)
      }

      if (path === `/xrpc/${app.kleja.listRequests.$nsid}`) {
        const rawDid = url.searchParams.get('did')
        const params = app.kleja.listRequests.$params.$safeValidate(rawDid === null ? {} : { did: rawDid })
        if (!params.success) return void fail('InvalidRequest')
        const requests = await data.openRequests(params.value.did)
        return void send(200, 'application/json', lexStringify({ requests }), cors)
      }

      const imageMatch = /^\/image\/(did:[a-z]+:[A-Za-z0-9._:%-]+)$/.exec(path)
      if (!imageMatch) return void notFound()
      const rawDid = imageMatch[1]!
      if (!l.isDidString(rawDid)) return void notFound()

      const view = await data.profile(rawDid)
      const avatar = view?.profile.avatar
      const cid = getBlobCidString(avatar)
      const mimeType = getBlobMime(avatar)
      const body = cid ? await data.blob(rawDid, cid) : undefined
      if (!avatar || !cid || !body) return void notFound()

      return void send(200, mimeType === 'image/png' ? 'image/png' : 'image/jpeg', body, {
        'content-security-policy': "default-src 'none'; sandbox",
        ...(url.searchParams.get('v') === cid && {
          'cache-control': 'public, max-age=31536000, immutable',
        }),
      })
    } catch (error) {
      console.error(error)
      send(500, 'text/plain; charset=utf-8', 'error')
    }
  }
}

import type { RequestListener } from 'node:http'
import { API, SITE } from './config.js'
import * as app from './lexicons/app.js'
import { type Profile, renderProfile } from './page.js'

export interface Data {
  openRequests(did?: string): Promise<unknown[]>
  profile(did: string): Promise<Profile | undefined>
  publication(did: string): Promise<string | undefined>
  blueskyAvatar(did: string): Promise<string | undefined>
  blob(did: string, cid: string): Promise<Uint8Array | undefined>
}

const defaultImage = `${SITE}/kleja-flat-pfp.png`

const didDocument = JSON.stringify({
  '@context': ['https://www.w3.org/ns/did/v1'],
  id: 'did:web:api.kleja.app',
  service: [{ id: '#kleja_appview', type: 'KlejaAppView', serviceEndpoint: 'https://api.kleja.app' }],
})

export function createHandler(data: Data, render = renderProfile): RequestListener {
  return async (req, res) => {
    const send = (status: number, type: string, body: string | Uint8Array, headers: Record<string, string> = {}) =>
      res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...headers }).end(body)
    const notFound = () => send(404, 'text/plain; charset=utf-8', 'not found')

    try {
      const url = new URL(req.url ?? '/', SITE)
      const path = decodeURIComponent(url.pathname)

      if (path === '/.well-known/did.json') {
        return void send(200, 'application/json', didDocument)
      }

      if (path === `/xrpc/${app.kleja.getProfile.$nsid}`) {
        const cors = { 'access-control-allow-origin': SITE }
        const fail = (error: string) => send(400, 'application/json', JSON.stringify({ error }), cors)
        const params = app.kleja.getProfile.$params.$safeValidate({ did: url.searchParams.get('did') ?? undefined })
        if (!params.success) return void fail('InvalidRequest')
        const profile = await data.profile(params.value.did!)
        if (!profile) return void fail('ProfileNotFound')
        return void send(200, 'application/json', JSON.stringify(profile), cors)
      }

      if (path === `/xrpc/${app.kleja.listRequests.$nsid}`) {
        const cors = { 'access-control-allow-origin': SITE }
        const did = url.searchParams.get('did')
        const params = app.kleja.listRequests.$params.$safeValidate(did === null ? {} : { did })
        if (!params.success) return void send(400, 'application/json', JSON.stringify({ error: 'InvalidRequest' }), cors)
        const body = JSON.stringify({ requests: await data.openRequests(params.value.did) })
        return void send(200, 'application/json', body, cors)
      }

      if (path === '/api/requests') {
        const body = JSON.stringify(await data.openRequests())
        return void send(200, 'application/json', body, { 'access-control-allow-origin': SITE })
      }

      const match = /^\/(s|image|\.well-known\/site\.standard\.publication\/s)\/(did:[a-z]+:[A-Za-z0-9._:%-]+)$/.exec(path)
      if (!match) return void notFound()
      const [, route, did] = match as unknown as [string, string, string]

      if (route === '.well-known/site.standard.publication/s') {
        const publication = await data.publication(did)
        return void (publication ? send(200, 'text/plain; charset=utf-8', publication) : notFound())
      }

      const profile = await data.profile(did)
      if (!profile) return void notFound()

      if (route === 'image') {
        const body = profile.avatar && (await data.blob(did, profile.avatar.ref.$link))
        if (!profile.avatar || !body) return void notFound()
        return void send(200, profile.avatar.mimeType === 'image/png' ? 'image/png' : 'image/jpeg', body, {
          'content-security-policy': "default-src 'none'; sandbox",
          ...(url.searchParams.get('v') === profile.avatar.ref.$link && {
            'cache-control': 'public, max-age=31536000, immutable',
          }),
        })
      }

      const image = profile.avatar ? `${API}/image/${did}?v=${profile.avatar.ref.$link}` : ((await data.blueskyAvatar(did)) ?? defaultImage)
      const html = await render({ did, profile, image, publication: await data.publication(did) })
      send(200, 'text/html; charset=utf-8', html)
    } catch (error) {
      console.error(error)
      send(500, 'text/plain; charset=utf-8', 'error')
    }
  }
}

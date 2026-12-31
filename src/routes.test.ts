import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { lexParse, parseCid } from '@atproto/lex'
import * as app from './lexicons/app.js'
import type { ProfileView } from './lexicons/app/kleja/getProfile.defs.js'
import type { RequestView } from './lexicons/app/kleja/listRequests.defs.js'
import { createHandler, type Data } from './routes.js'

const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa' as const
const rkey = '3l2s5t6u7v8w2' as const
const cid = parseCid('bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku')
const publication = `at://${did}/site.standard.publication/abc` as const

const baseProfile = {
  $type: 'app.kleja.profile' as const,
  name: 'Test person',
  description: 'About me',
  ways: [{ kind: 'donate' as const, link: 'https://example.com' as const }],
  createdAt: '2026-12-01T00:00:00.000Z' as const,
}

const profileView: ProfileView = {
  did,
  handle: 'alice.outof.coffee',
  verified: true,
  publication,
  profile: baseProfile,
}

const requestView: RequestView = {
  did,
  uri: `at://${did}/app.kleja.request/${rkey}`,
  handle: 'alice.outof.coffee',
  verified: true,
  request: {
    $type: 'app.kleja.request',
    profile: `at://${did}/app.kleja.profile/self`,
    title: 'Winter coat',
    text: 'Looking for a warm coat in medium.',
    open: true,
    createdAt: '2026-12-02T00:00:00.000Z',
  },
  profile: baseProfile,
}

function data(overrides: Partial<Data> = {}): Data {
  return {
    openRequests: async (filterDid) => (!filterDid || filterDid === did ? [requestView] : []),
    request: async (id, key) => (id === did && key === rkey ? requestView : undefined),
    profile: async (id) => (id === did ? profileView : undefined),
    blob: async () => undefined,
    ...overrides,
  }
}

async function get(
  path: string,
  source = data(),
  config = { siteUrl: 'https://kleja.app', apiUrl: 'https://api.kleja.app' },
) {
  const server = createServer(createHandler(source, config))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
    return { status: response.status, headers: response.headers, body: await response.text() }
  } finally {
    server.close()
  }
}

test('healthcheck returns ok', async () => {
  const { status, headers, body } = await get('/_health')
  assert.equal(status, 200)
  assert.equal(headers.get('content-type'), 'application/json')
  assert.deepEqual(JSON.parse(body), { ok: true })
})

test('DID document reflects configured API host', async () => {
  const { status, body } = await get('/.well-known/did.json', data(), {
    siteUrl: 'https://example.org',
    apiUrl: 'https://api.example.org',
  })
  assert.equal(status, 200)
  const doc = JSON.parse(body)
  assert.equal(doc.id, 'did:web:api.example.org')
  assert.equal(doc.service[0].serviceEndpoint, 'https://api.example.org')
})

test('getProfile returns a schema-valid profileView and handles errors', async () => {
  const ok = await get(`/xrpc/app.kleja.getProfile?did=${did}`)
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://kleja.app')
  const parsed = app.kleja.getProfile.profileView.safeValidate(lexParse(ok.body))
  assert.ok(parsed.success)
  assert.equal(parsed.value.verified, true)
  assert.equal(parsed.value.publication, publication)

  const missing = await get('/xrpc/app.kleja.getProfile?did=did:plc:bbbbbbbbbbbbbbbbbbbbbbbb')
  assert.equal(missing.status, 400)
  assert.deepEqual(JSON.parse(missing.body), { error: 'ProfileNotFound' })

  const invalid = await get('/xrpc/app.kleja.getProfile?did=not-a-did')
  assert.equal(invalid.status, 400)
  assert.deepEqual(JSON.parse(invalid.body), { error: 'InvalidRequest' })
})

test('getRequest returns a schema-valid requestView and handles errors', async () => {
  const ok = await get(`/xrpc/app.kleja.getRequest?did=${did}&rkey=${rkey}`)
  assert.equal(ok.status, 200)
  const parsed = app.kleja.listRequests.requestView.safeValidate(lexParse(ok.body))
  assert.ok(parsed.success)
  assert.equal(parsed.value.request.title, 'Winter coat')
  assert.equal(parsed.value.verified, true)

  const missing = await get(`/xrpc/app.kleja.getRequest?did=${did}&rkey=missing`)
  assert.equal(missing.status, 400)
  assert.deepEqual(JSON.parse(missing.body), { error: 'RequestNotFound' })

  const invalid = await get('/xrpc/app.kleja.getRequest?did=bad')
  assert.equal(invalid.status, 400)
  assert.deepEqual(JSON.parse(invalid.body), { error: 'InvalidRequest' })
})

test('listRequests supports optional did filtering and validates params', async () => {
  const all = await get('/xrpc/app.kleja.listRequests')
  assert.equal(all.status, 200)
  const allBody = lexParse(all.body) as { requests: unknown[] }
  assert.equal(allBody.requests.length, 1)
  assert.ok(app.kleja.listRequests.requestView.safeValidate(allBody.requests[0]).success)

  const filteredEmpty = await get('/xrpc/app.kleja.listRequests?did=did:plc:bbbbbbbbbbbbbbbbbbbbbbbb')
  assert.equal(filteredEmpty.status, 200)
  assert.deepEqual(JSON.parse(filteredEmpty.body), { requests: [] })

  const invalid = await get('/xrpc/app.kleja.listRequests?did=bad')
  assert.equal(invalid.status, 400)
  assert.deepEqual(JSON.parse(invalid.body), { error: 'InvalidRequest' })
})

test('removed legacy routes return 404', async () => {
  for (const path of [`/s/${did}`, '/api/requests', `/.well-known/site.standard.publication/s/${did}`]) {
    assert.equal((await get(path)).status, 404, path)
  }
})

test('pictures are served with blob security and cache headers', async () => {
  const withAvatar: ProfileView = {
    ...profileView,
    profile: {
      ...baseProfile,
      avatar: { $type: 'blob', ref: cid, mimeType: 'image/png', size: 3 },
    },
  }
  const source = data({
    profile: async (id) => (id === did ? withAvatar : undefined),
    blob: async () => new Uint8Array([1, 2, 3]),
  })
  const { status, headers } = await get(`/image/${did}?v=${cid.toString()}`, source)
  assert.equal(status, 200)
  assert.equal(headers.get('content-type'), 'image/png')
  assert.equal(headers.get('content-security-policy'), "default-src 'none'; sandbox")
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
  assert.equal(headers.get('cache-control'), 'public, max-age=31536000, immutable')

  assert.equal((await get('/image/did:plc:bbbbbbbbbbbbbbbbbbbbbbbb', source)).status, 404)
})

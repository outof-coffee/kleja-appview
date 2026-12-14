import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { Profile } from './page.js'
import { createHandler, type Data } from './routes.js'

const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
const publication = `at://${did}/site.standard.publication/abc`
const profile: Profile = {
  name: 'Test person',
  description: 'About me',
  ways: [{ kind: 'donate', link: 'https://example.com' }],
}

function data(overrides: Partial<Data> = {}): Data {
  return {
    openRequests: async () => [],
    profile: async (id) => (id === did ? profile : undefined),
    publication: async (id) => (id === did ? publication : undefined),
    blueskyAvatar: async () => undefined,
    blob: async () => undefined,
    ...overrides,
  }
}

async function get(path: string, source = data(), render?: Parameters<typeof createHandler>[1]) {
  const server = createServer(createHandler(source, render))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
    return { status: response.status, headers: response.headers, body: await response.text() }
  } finally {
    server.close()
  }
}

test('profile page carries card tags and the publication link', async () => {
  const { status, body } = await get(`/s/${did}`)
  assert.equal(status, 200)
  assert.match(body, /property="og:title" content="Test person"/)
  assert.match(body, /property="og:image" content="https:\/\/kleja\.app\/kleja-flat-pfp\.png"/)
  assert.ok(body.includes(`rel="site.standard.publication" href="${publication}"`))
  assert.ok(body.includes(`location.replace("https://kleja.app/profile/${did}")`))
})

test('unknown profiles are not found on every profile route', async () => {
  const other = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb'
  for (const path of [`/s/${other}`, `/image/${other}`, `/.well-known/site.standard.publication/s/${other}`]) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await get('/s/nonsense')).status, 404)
})

test('verification returns only the publication address', async () => {
  const { headers, body } = await get(`/.well-known/site.standard.publication/s/${did}`)
  assert.equal(body, publication)
  assert.match(headers.get('content-type')!, /^text\/plain/)
})

test('a failed render sends an error and no page', async () => {
  const { status, body } = await get(`/s/${did}`, data(), async () => {
    throw new Error('render failed')
  })
  assert.equal(status, 500)
  assert.equal(body, 'error')
})

test('hostile text and links are neutralised', async () => {
  const attack = '"></title></style><script>alert(1)</script>'
  const hostile: Profile = {
    name: attack,
    description: attack,
    ways: [{ kind: attack, link: 'javascript:alert(1)', note: attack }],
  }
  const { status, body } = await get(`/s/${did}`, data({ profile: async () => hostile }))
  assert.equal(status, 200)
  const markup = body.replace(/<script>location\.replace\([^<]*\)<\/script>/, '').replace(/="[^"]*"/g, '=""')
  assert.ok(!markup.includes('<script'))
  assert.ok(!body.includes('javascript:'))
  assert.equal(markup.split('</title>').length, 2)
  assert.equal(markup.split('</style>').length, 2)
})

test('pictures are served with the blob security headers', async () => {
  const withAvatar: Profile = { ...profile, avatar: { ref: { $link: 'cid' }, mimeType: 'image/png' } }
  const source = data({ profile: async () => withAvatar, blob: async () => new Uint8Array([1, 2, 3]) })
  const { status, headers } = await get(`/image/${did}`, source)
  assert.equal(status, 200)
  assert.equal(headers.get('content-type'), 'image/png')
  assert.equal(headers.get('content-security-policy'), "default-src 'none'; sandbox")
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
})

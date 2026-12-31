import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Db, Indexer } from './indexer.js'

function mockDb() {
  const calls: { sql: string; values: unknown[] | undefined }[] = []
  const db: Db = {
    async query(sql, values) {
      calls.push({ sql, values })
      return { rows: [], rowCount: 1 }
    },
  }
  return { db, calls }
}

const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
const verifierDid = 'did:plc:verifier1111111111111111'

test('indexer stores valid profiles, requests, publications, and verifications', async () => {
  const { db, calls } = mockDb()
  const indexer = new Indexer(db, {
    siteUrl: 'https://kleja.app',
    verifierDid,
    excludedLabel: 'rotten-bean',
  })

  await indexer.handleRecord({
    action: 'create',
    did,
    collection: 'app.kleja.profile',
    rkey: 'self',
    record: {
      $type: 'app.kleja.profile',
      name: 'Alice',
      description: 'Need groceries',
      ways: [{ kind: 'donate', link: 'https://example.com' }],
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  })
  assert.match(calls[0]!.sql, /INSERT INTO kleja\.profile/)

  await indexer.handleRecord({
    action: 'create',
    did,
    collection: 'site.standard.publication',
    rkey: 'pub1',
    record: { url: `https://kleja.app/profile/${did}`, name: 'Alice' },
  })
  assert.match(calls[1]!.sql, /INSERT INTO kleja\.publication/)

  await indexer.handleRecord({
    action: 'create',
    did: verifierDid,
    collection: 'app.bsky.graph.verification',
    rkey: 'ver1',
    record: {
      $type: 'app.bsky.graph.verification',
      subject: did,
      handle: 'alice.outof.coffee',
      displayName: 'Alice',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  })
  assert.match(calls[2]!.sql, /INSERT INTO kleja\.verification/)

  const ignored = await indexer.handleRecord({
    action: 'create',
    did,
    collection: 'app.bsky.graph.verification',
    rkey: 'spoof',
    record: {
      $type: 'app.bsky.graph.verification',
      subject: did,
      handle: 'alice.outof.coffee',
      displayName: 'Alice',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  })
  assert.equal(ignored, false)
  assert.equal(calls.length, 3)
})

test('indexer respects configurable and disabled excludedLabel', async () => {
  const { db, calls } = mockDb()
  const custom = new Indexer(db, {
    siteUrl: 'https://kleja.app',
    verifierDid,
    excludedLabel: 'custom-ban',
  })

  await custom.handleLabels(42, [
    { uri: did, val: 'rotten-bean' },
    { uri: did, val: 'custom-ban' },
  ])
  assert.equal(calls.length, 2)
  assert.match(calls[0]!.sql, /INSERT INTO kleja\.rotten/)
  assert.match(calls[1]!.sql, /INSERT INTO kleja\.label_cursor/)

  const disabledCalls = mockDb()
  const disabled = new Indexer(disabledCalls.db, {
    siteUrl: 'https://kleja.app',
    verifierDid,
    excludedLabel: '',
  })
  await disabled.handleLabels(43, [{ uri: did, val: 'custom-ban' }])
  assert.equal(disabledCalls.calls.length, 0)
})

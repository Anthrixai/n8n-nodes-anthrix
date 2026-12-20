import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
	BoundedReplayCache,
	decodeSigningSecret,
	signStandardWebhook,
	verifyStandardWebhook,
} = require('../dist/nodes/Anthrix/webhookVerification.js');

// Deterministic test secret (32 zero-seeded base64 bytes, strictly synthetic test fixture)
const TEST_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const OTHER_SECRET = 'whsec_dGVzdC1vdGhlci1zZWNyZXQtZm9yLXVuaXQtdGVzdHM=';

test('decodeSigningSecret strips whsec_ prefix and validates base64', () => {
	const key = decodeSigningSecret(TEST_SECRET);
	assert.ok(Buffer.isBuffer(key));
	assert.ok(key.length > 0);
	assert.throws(() => decodeSigningSecret(''), /empty/i);
	assert.throws(() => decodeSigningSecret('whsec_not!valid@base64'), /base64/i);
});

test('signStandardWebhook and verifyStandardWebhook match Standard Webhooks v1 format', () => {
	const now = 1766200000;
	const webhookId = 'msg_test_001';
	const rawBody = JSON.stringify({
		id: 'evt_123',
		type: 'session.data_ready',
		api_version: '2026-12-01',
		created_at: '2026-12-20T12:00:00.000Z',
		workspace_id: 'ws_test',
		correlation_id: 'corr_123',
		data: { sessionId: 'sess_123', summary: 'Completed' },
	});
	const sig = signStandardWebhook(TEST_SECRET, webhookId, now, rawBody);
	assert.ok(sig.startsWith('v1,'));

	const res = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody: Buffer.from(rawBody, 'utf8'),
		headers: {
			'Webhook-Id': webhookId,
			'Webhook-Timestamp': String(now),
			'Webhook-Signature': sig,
		},
		nowSeconds: now + 5,
	});
	assert.equal(res.ok, true);
	assert.equal(res.webhookId, webhookId);
	assert.equal(res.timestampSeconds, now);
});

test('verifyStandardWebhook supports multiple space-delimited signatures (key rotation)', () => {
	const now = 1766200000;
	const webhookId = 'msg_rot_001';
	const rawBody = '{"id":"evt_rot","type":"session.data_ready"}';
	const oldSig = signStandardWebhook(OTHER_SECRET, webhookId, now, rawBody);
	const validSig = signStandardWebhook(TEST_SECRET, webhookId, now, rawBody);

	const res = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody,
		headers: {
			'webhook-id': webhookId,
			'webhook-timestamp': String(now),
			'webhook-signature': `${oldSig} ${validSig}`,
		},
		nowSeconds: now,
	});
	assert.equal(res.ok, true);
});

test('verifyStandardWebhook enforces exact raw-body byte integrity (whitespace sensitivity)', () => {
	const now = 1766200000;
	const webhookId = 'msg_raw_001';
	const rawWithSpaces = '{ "id" : "evt_1", "type" : "session.data_ready" }';
	const reserialized = JSON.stringify(JSON.parse(rawWithSpaces));
	const sig = signStandardWebhook(TEST_SECRET, webhookId, now, rawWithSpaces);

	const okRaw = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody: Buffer.from(rawWithSpaces, 'utf8'),
		headers: {
			'webhook-id': webhookId,
			'webhook-timestamp': String(now),
			'webhook-signature': sig,
		},
		nowSeconds: now,
	});
	assert.equal(okRaw.ok, true);

	const badReserialized = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody: Buffer.from(reserialized, 'utf8'),
		headers: {
			'webhook-id': webhookId,
			'webhook-timestamp': String(now),
			'webhook-signature': sig,
		},
		nowSeconds: now,
	});
	assert.equal(badReserialized.ok, false);
	assert.equal(badReserialized.code, 'INVALID_SIGNATURE');
});

test('verifyStandardWebhook rejects missing secret, invalid signature, missing headers, and old timestamps without leaking secret', () => {
	const now = 1766200000;
	const rawBody = '{"id":"evt_2"}';
	const sig = signStandardWebhook(TEST_SECRET, 'msg_2', now, rawBody);

	const noSecret = verifyStandardWebhook({
		secret: '',
		rawBody,
		headers: { 'webhook-id': 'msg_2', 'webhook-timestamp': String(now), 'webhook-signature': sig },
		nowSeconds: now,
	});
	assert.equal(noSecret.ok, false);
	assert.equal(noSecret.code, 'SIGNING_SECRET_NOT_CONFIGURED');

	const wrongSecret = verifyStandardWebhook({
		secret: OTHER_SECRET,
		rawBody,
		headers: { 'webhook-id': 'msg_2', 'webhook-timestamp': String(now), 'webhook-signature': sig },
		nowSeconds: now,
	});
	assert.equal(wrongSecret.ok, false);
	assert.equal(wrongSecret.code, 'INVALID_SIGNATURE');
	assert.ok(!wrongSecret.message.includes(OTHER_SECRET));
	assert.ok(!wrongSecret.message.includes(TEST_SECRET));

	const missingHdr = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody,
		headers: { 'webhook-id': 'msg_2' },
		nowSeconds: now,
	});
	assert.equal(missingHdr.ok, false);
	assert.equal(missingHdr.code, 'MISSING_SIGNATURE_HEADERS');

	const badTs = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody,
		headers: { 'webhook-id': 'msg_2', 'webhook-timestamp': 'not-a-number', 'webhook-signature': sig },
		nowSeconds: now,
	});
	assert.equal(badTs.ok, false);
	assert.equal(badTs.statusCode, 400);
	assert.equal(badTs.code, 'INVALID_TIMESTAMP');

	const oldTs = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody,
		headers: { 'webhook-id': 'msg_2', 'webhook-timestamp': String(now - 301), 'webhook-signature': signStandardWebhook(TEST_SECRET, 'msg_2', now - 301, rawBody) },
		nowSeconds: now,
		toleranceSeconds: 300,
	});
	assert.equal(oldTs.ok, false);
	assert.equal(oldTs.code, 'TIMESTAMP_OUT_OF_TOLERANCE');
});

test('BoundedReplayCache rejects replayed webhook-id and bounds memory size', () => {
	const cache = new BoundedReplayCache(3);
	const now = 1766200000;
	const rawBody = '{"id":"evt_replay"}';
	const sig = signStandardWebhook(TEST_SECRET, 'msg_replay', now, rawBody);

	const first = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody,
		headers: { 'webhook-id': 'msg_replay', 'webhook-timestamp': String(now), 'webhook-signature': sig },
		nowSeconds: now,
		replayCache: cache,
		rejectReplays: true,
	});
	assert.equal(first.ok, true);

	const second = verifyStandardWebhook({
		secret: TEST_SECRET,
		rawBody,
		headers: { 'webhook-id': 'msg_replay', 'webhook-timestamp': String(now), 'webhook-signature': sig },
		nowSeconds: now + 10,
		replayCache: cache,
		rejectReplays: true,
	});
	assert.equal(second.ok, false);
	assert.equal(second.code, 'REPLAYED_WEBHOOK_ID');

	// Bounded eviction check
	cache.record('a', now, 600);
	cache.record('b', now, 600);
	cache.record('c', now, 600);
	assert.equal(cache.size, 3);
});

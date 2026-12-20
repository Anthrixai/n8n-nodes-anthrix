import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { AnthrixTrigger, triggerReplayCache } = require('../dist/nodes/Anthrix/AnthrixTrigger.node.js');
const { signStandardWebhook } = require('../dist/nodes/Anthrix/webhookVerification.js');

const TEST_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';

function createHookContext({ params, staticData = {}, httpHandler, webhookUrl = 'https://n8n.example.com/webhook/anthrix-1' }) {
	const requests = [];
	const node = { name: 'Anthrix Trigger', type: 'n8n-nodes-anthrix.anthrixTrigger', typeVersion: 1 };
	const ctx = {
		getNode: () => node,
		getNodeWebhookUrl: () => webhookUrl,
		getWorkflowStaticData: () => staticData,
		getCredentials: async () => ({
			apiKey: 'ax_live_test_key_placeholder_12345678901234567890',
			baseUrl: 'https://anthrixai.com/api/v1/external',
			webhookSigningSecret: TEST_SECRET,
		}),
		getNodeParameter: (name, fallback) =>
			Object.prototype.hasOwnProperty.call(params, name) ? params[name] : fallback,
		helpers: {
			httpRequestWithAuthentication: async function (_credType, options) {
				requests.push(options);
				return httpHandler(options);
			},
		},
	};
	return { ctx, requests, staticData };
}

function createWebhookContext({ rawBody, headers, signingSecret = TEST_SECRET, params = {} }) {
	let statusCode = 200;
	let responseJson = null;
	const node = { name: 'Anthrix Trigger', type: 'n8n-nodes-anthrix.anthrixTrigger', typeVersion: 1 };
	const ctx = {
		getNode: () => node,
		getRequestObject: () => ({ rawBody, headers }),
		getResponseObject: () => ({
			status(code) {
				statusCode = code;
				return {
					json(payload) {
						responseJson = payload;
					},
				};
			},
		}),
		getCredentials: async () => ({
			apiKey: 'ax_live_test_key_placeholder_12345678901234567890',
			baseUrl: 'https://anthrixai.com/api/v1/external',
			webhookSigningSecret: signingSecret,
		}),
		getNodeParameter: (name, fallback) =>
			Object.prototype.hasOwnProperty.call(params, name) ? params[name] : fallback,
		helpers: {
			returnJsonArray: (data) => [{ json: data }],
		},
	};
	return {
		ctx,
		getStatus: () => statusCode,
		getResponseJson: () => responseJson,
	};
}

test('Trigger automatic lifecycle creates subscription with url & dataScope, never stores secret in staticData, deduplicates on re-activation, and deletes cleanly', async () => {
	const trigger = new AnthrixTrigger();
	const staticData = {};
	const webhookUrl = 'https://n8n.example.com/webhook/anthrix-auto';

	// 1. checkExists -> false
	{
		const { ctx, requests } = createHookContext({
			params: { subscriptionMode: 'automatic', agentId: 'ag_123' },
			staticData,
			webhookUrl,
			httpHandler: async () => ({ subscriptions: [] }),
		});
		const exists = await trigger.webhookMethods.default.checkExists.call(ctx);
		assert.equal(exists, false);
		assert.equal(requests[0].qs.agentId, 'ag_123');
	}

	// 2. create -> calls POST /event-subscriptions with url, dataScope and the credential's client-supplied signingSecret
	{
		const { ctx, requests } = createHookContext({
			params: {
				subscriptionMode: 'automatic',
				agentId: 'ag_123',
				dataScope: 'answers',
				options: { subscriptionName: 'n8n Production' },
			},
			staticData,
			webhookUrl,
			httpHandler: async () => ({
				subscription: { id: 'sub_789', destinationUrl: webhookUrl },
				secretSource: 'client',
			}),
		});
		const created = await trigger.webhookMethods.default.create.call(ctx);
		assert.equal(created, true);
		assert.equal(requests[0].method, 'POST');
		assert.deepEqual(requests[0].body, {
			agentId: 'ag_123',
			url: webhookUrl,
			dataScope: 'answers',
			enabled: true,
			signingSecret: TEST_SECRET,
			name: 'n8n Production',
		});
		assert.equal(staticData.subscriptionId, 'sub_789');
		// CRITICAL SECURITY ASSERTION: No signing secret in staticData
		assert.equal(JSON.stringify(staticData).includes('whsec_'), false);
		assert.equal(staticData.secret, undefined);
	}

	// 3. Repeated activation checkExists -> returns true without creating duplicate
	{
		const { ctx } = createHookContext({
			params: { subscriptionMode: 'automatic', agentId: 'ag_123' },
			staticData,
			webhookUrl,
			httpHandler: async () => ({
				subscriptions: [{ id: 'sub_789', destinationUrl: webhookUrl }],
			}),
		});
		const exists = await trigger.webhookMethods.default.checkExists.call(ctx);
		assert.equal(exists, true);
	}

	// 4. Deactivation/deletion -> calls DELETE /event-subscriptions/sub_789 and clears staticData
	{
		const { ctx, requests } = createHookContext({
			params: { subscriptionMode: 'automatic', agentId: 'ag_123' },
			staticData,
			webhookUrl,
			httpHandler: async () => ({ ok: true }),
		});
		const deleted = await trigger.webhookMethods.default.delete.call(ctx);
		assert.equal(deleted, true);
		assert.equal(requests[0].method, 'DELETE');
		assert.equal(requests[0].url, 'https://anthrixai.com/api/v1/external/event-subscriptions/sub_789');
		assert.equal(staticData.subscriptionId, undefined);
	}
});

test('Trigger delete handles 404 gracefully and surfaces non-404 errors', async () => {
	const trigger = new AnthrixTrigger();
	// 404 ignored
	{
		const staticData = { subscriptionId: 'sub_gone' };
		const { ctx } = createHookContext({
			params: { subscriptionMode: 'automatic', agentId: 'ag_1' },
			staticData,
			httpHandler: async () => {
				const e = new Error('Not found');
				e.httpCode = '404';
				throw e;
			},
		});
		const res = await trigger.webhookMethods.default.delete.call(ctx);
		assert.equal(res, true);
		assert.equal(staticData.subscriptionId, undefined);
	}
	// 500 surfaced
	{
		const staticData = { subscriptionId: 'sub_err' };
		const { ctx } = createHookContext({
			params: { subscriptionMode: 'automatic', agentId: 'ag_1' },
			staticData,
			httpHandler: async () => {
				const e = new Error('Internal Server Error');
				e.httpCode = '500';
				throw e;
			},
		});
		await assert.rejects(() => trigger.webhookMethods.default.delete.call(ctx));
	}
});

test('Trigger webhook() accepts valid signed session.data_ready event and rejects invalid/missing/replayed/rawBody-less requests', async () => {
	triggerReplayCache.clear();
	const trigger = new AnthrixTrigger();
	const now = Math.floor(Date.now() / 1000);
	const payloadObj = {
		id: 'evt_9001',
		type: 'session.data_ready',
		api_version: '2026-12-01',
		created_at: '2026-12-20T13:00:00.000Z',
		workspace_id: 'ws_1',
		correlation_id: 'corr_1',
		data: { sessionId: 'sess_9001', summary: 'All done' },
	};
	const rawBody = Buffer.from(JSON.stringify(payloadObj), 'utf8');
	const sig = signStandardWebhook(TEST_SECRET, 'msg_valid_1', now, rawBody);

	// Valid event
	{
		const { ctx } = createWebhookContext({
			rawBody,
			headers: {
				'webhook-id': 'msg_valid_1',
				'webhook-timestamp': String(now),
				'webhook-signature': sig,
			},
		});
		const res = await trigger.webhook.call(ctx);
		assert.ok(res.workflowData);
		assert.equal(res.workflowData[0][0].json.id, 'evt_9001');
		assert.equal(res.workflowData[0][0].json._anthrixDelivery.verified, true);
		// Never leaks secret in node output
		assert.equal(JSON.stringify(res.workflowData).includes(TEST_SECRET), false);
	}

	// Replayed webhook-id rejected with 401
	{
		const { ctx, getStatus, getResponseJson } = createWebhookContext({
			rawBody,
			headers: {
				'webhook-id': 'msg_valid_1',
				'webhook-timestamp': String(now),
				'webhook-signature': sig,
			},
		});
		const res = await trigger.webhook.call(ctx);
		assert.equal(res.noWebhookResponse, true);
		assert.equal(getStatus(), 401);
		assert.equal(getResponseJson().error, 'REPLAYED_WEBHOOK_ID');
	}

	// Missing rawBody rejected with 400 (never falls back to JSON.stringify)
	{
		const { ctx, getStatus, getResponseJson } = createWebhookContext({
			rawBody: undefined,
			headers: {
				'webhook-id': 'msg_no_raw',
				'webhook-timestamp': String(now),
				'webhook-signature': sig,
			},
		});
		const res = await trigger.webhook.call(ctx);
		assert.equal(res.noWebhookResponse, true);
		assert.equal(getStatus(), 400);
		assert.equal(getResponseJson().error, 'RAW_BODY_UNAVAILABLE');
	}

	// Missing signing secret fails closed with 401
	{
		const { ctx, getStatus, getResponseJson } = createWebhookContext({
			rawBody,
			signingSecret: '',
			headers: {
				'webhook-id': 'msg_no_sec',
				'webhook-timestamp': String(now),
				'webhook-signature': sig,
			},
		});
		const res = await trigger.webhook.call(ctx);
		assert.equal(res.noWebhookResponse, true);
		assert.equal(getStatus(), 401);
		assert.equal(getResponseJson().error, 'SIGNING_SECRET_NOT_CONFIGURED');
	}
});

test('clientSigningSecretOrNull enforces Anthrix signingSecret format (whsec_ + standard base64, >= 24 bytes)', () => {
	const { clientSigningSecretOrNull } = require('../dist/nodes/Anthrix/AnthrixTrigger.node.js');
	assert.equal(clientSigningSecretOrNull(TEST_SECRET), TEST_SECRET);
	assert.equal(clientSigningSecretOrNull(`  ${TEST_SECRET}  `), TEST_SECRET);
	assert.equal(clientSigningSecretOrNull(''), null);
	assert.equal(clientSigningSecretOrNull(undefined), null);
	assert.equal(clientSigningSecretOrNull(TEST_SECRET.slice('whsec_'.length)), null);
	assert.equal(clientSigningSecretOrNull('whsec_c2hvcnQ='), null);
	assert.equal(clientSigningSecretOrNull('whsec_not!valid@base64'), null);
});

test('Automatic create fails closed before calling Anthrix when the credential has no valid signing secret', async () => {
	const trigger = new AnthrixTrigger();
	for (const secret of ['', 'whsec_c2hvcnQ=', 'plain-text-secret']) {
		const { ctx, requests } = createHookContext({
			params: { subscriptionMode: 'automatic', agentId: 'ag_123', dataScope: 'answers' },
			staticData: {},
			httpHandler: async () => ({ subscription: { id: 'should_not_run' }, secretSource: 'client' }),
		});
		ctx.getCredentials = async () => ({
			apiKey: 'ax_live_test_key_placeholder_12345678901234567890',
			baseUrl: 'https://anthrixai.com/api/v1/external',
			webhookSigningSecret: secret,
		});
		await assert.rejects(() => trigger.webhookMethods.default.create.call(ctx), /Webhook Signing Secret/);
		assert.equal(requests.length, 0);
	}
});

test('Automatic create removes the subscription and fails when Anthrix does not confirm secretSource client', async () => {
	const trigger = new AnthrixTrigger();
	const staticData = {};
	const { ctx, requests } = createHookContext({
		params: { subscriptionMode: 'automatic', agentId: 'ag_123', dataScope: 'summary' },
		staticData,
		httpHandler: async (opts) =>
			opts.method === 'DELETE'
				? { ok: true }
				: {
						subscription: { id: 'sub_server', destinationUrl: 'https://n8n.example.com/webhook/anthrix-1' },
						secret: 'whsec_server_generated_secret_never_stored_anywhere',
					},
	});
	await assert.rejects(() => trigger.webhookMethods.default.create.call(ctx), /did not accept the client-supplied signing secret/);
	assert.equal(requests.length, 2);
	assert.equal(requests[1].method, 'DELETE');
	assert.ok(requests[1].url.endsWith('/event-subscriptions/sub_server'));
	assert.equal(staticData.subscriptionId, undefined);
	assert.equal(JSON.stringify(staticData).includes('whsec_'), false);
});

test('Automatic create surfaces Anthrix registration failure without storing anything', async () => {
	const trigger = new AnthrixTrigger();
	const staticData = {};
	const { ctx } = createHookContext({
		params: { subscriptionMode: 'automatic', agentId: 'ag_123', dataScope: 'answers' },
		staticData,
		httpHandler: async () => {
			const e = new Error('FORBIDDEN');
			e.httpCode = '403';
			throw e;
		},
	});
	await assert.rejects(() => trigger.webhookMethods.default.create.call(ctx));
	assert.equal(staticData.subscriptionId, undefined);
});

test('Manual mode create does not call Anthrix and does not require sending a signing secret', async () => {
	const trigger = new AnthrixTrigger();
	const { ctx, requests } = createHookContext({
		params: { subscriptionMode: 'manual' },
		httpHandler: async () => ({}),
	});
	assert.equal(await trigger.webhookMethods.default.create.call(ctx), true);
	assert.equal(await trigger.webhookMethods.default.checkExists.call(ctx), true);
	assert.equal(await trigger.webhookMethods.default.delete.call(ctx), true);
	assert.equal(requests.length, 0);
});

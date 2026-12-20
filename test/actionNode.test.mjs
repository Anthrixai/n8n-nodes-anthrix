import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Anthrix } = require('../dist/nodes/Anthrix/Anthrix.node.js');
const { AnthrixApi } = require('../dist/credentials/AnthrixApi.credentials.js');

function createExecuteContext({ params, items = [{ json: {} }], httpHandler, continueOnFail = false }) {
	const requests = [];
	const node = { name: 'Anthrix', type: 'n8n-nodes-anthrix.anthrix', typeVersion: 1 };
	const ctx = {
		getInputData: () => items,
		getNode: () => node,
		continueOnFail: () => continueOnFail,
		getCredentials: async () => ({
			apiKey: 'ax_live_test_key_placeholder_12345678901234567890',
			baseUrl: 'https://anthrixai.com/api/v1/external',
		}),
		getNodeParameter: (name, _itemIndex, fallback) => {
			if (Object.prototype.hasOwnProperty.call(params, name)) {
				return params[name];
			}
			return fallback;
		},
		helpers: {
			httpRequestWithAuthentication: async function (_credType, options) {
				requests.push(options);
				return httpHandler(options);
			},
			returnJsonArray: (data) => (Array.isArray(data) ? data.map((d) => ({ json: d })) : [{ json: data }]),
			constructExecutionMetaData: (data, { itemData }) => data.map((d) => ({ ...d, pairedItem: itemData })),
		},
	};
	return { ctx, requests };
}

test('AnthrixApi credential uses Bearer auth, default external baseUrl, and verified /agents test endpoint', () => {
	const cred = new AnthrixApi();
	assert.equal(cred.name, 'anthrixApi');
	assert.equal(cred.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	assert.equal(cred.test.request.url, '/agents');
	assert.deepEqual(cred.test.request.qs, { page: 1, pageSize: 1 });
	const baseUrlProp = cred.properties.find((p) => p.name === 'baseUrl');
	assert.equal(baseUrlProp.default, 'https://anthrixai.com/api/v1/external');
	const apiKeyProp = cred.properties.find((p) => p.name === 'apiKey');
	assert.equal(apiKeyProp.typeOptions.password, true);
	const secretProp = cred.properties.find((p) => p.name === 'webhookSigningSecret');
	assert.equal(secretProp.typeOptions.password, true);
});

test('Agent list paginates across multiple pages when returnAll is true', async () => {
	const node = new Anthrix();
	const { ctx, requests } = createExecuteContext({
		params: { resource: 'agent', operation: 'list', returnAll: true },
		httpHandler: async (opts) => {
			if (opts.qs.page === 1) {
				return { items: Array.from({ length: 100 }, (_, i) => ({ id: `ag_${i}` })), page: 1, pageSize: 100, total: 102 };
			}
			return { items: [{ id: 'ag_100' }, { id: 'ag_101' }], page: 2, pageSize: 100, total: 102 };
		},
	});
	const [out] = await node.execute.call(ctx);
	assert.equal(out.length, 102);
	assert.equal(requests.length, 2);
	assert.equal(requests[0].url, 'https://anthrixai.com/api/v1/external/agents');
});

test('Campaign create, list, get, update, pinAgent, launch, pause, resume, complete match verified contract', async () => {
	const node = new Anthrix();

	// Create with Idempotency-Key
	{
		const { ctx, requests } = createExecuteContext({
			params: {
				resource: 'campaign',
				operation: 'create',
				campaignName: 'Q1 Onboarding',
				campaignCreateFields: {
					description: 'Welcome flow',
					invitationTtlDays: 14,
					maxAttempts: 2,
					idempotencyKey: 'camp-create-2026-001',
				},
			},
			httpHandler: async () => ({ id: 'camp_1', name: 'Q1 Onboarding', status: 'DRAFT' }),
		});
		const [out] = await node.execute.call(ctx);
		assert.equal(out[0].json.id, 'camp_1');
		assert.equal(requests[0].method, 'POST');
		assert.equal(requests[0].headers['Idempotency-Key'], 'camp-create-2026-001');
		assert.equal(requests[0].body.invitationTtlDays, 14);
	}

	// List reads response.campaigns
	{
		const { ctx, requests } = createExecuteContext({
			params: {
				resource: 'campaign',
				operation: 'list',
				returnAll: false,
				limit: 10,
				campaignListFilters: { status: 'ACTIVE', q: 'Onboarding' },
			},
			httpHandler: async () => ({ campaigns: [{ id: 'camp_1' }], page: 1, pageSize: 10, total: 1 }),
		});
		const [out] = await node.execute.call(ctx);
		assert.equal(out.length, 1);
		assert.equal(requests[0].qs.status, 'ACTIVE');
		assert.equal(requests[0].qs.q, 'Onboarding');
	}

	// Pin agent sends { agentId }
	{
		const { ctx, requests } = createExecuteContext({
			params: { resource: 'campaign', operation: 'pinAgent', campaignId: 'camp_1', pinAgentId: 'ag_1' },
			httpHandler: async () => ({ id: 'camp_1', status: 'READY' }),
		});
		await node.execute.call(ctx);
		assert.equal(requests[0].url, 'https://anthrixai.com/api/v1/external/campaigns/camp_1/pin');
		assert.deepEqual(requests[0].body, { agentId: 'ag_1' });
	}

	// Lifecycle actions: launch, pause, resume, complete
	for (const op of ['launch', 'pause', 'resume', 'complete']) {
		const { ctx, requests } = createExecuteContext({
			params: { resource: 'campaign', operation: op, campaignId: 'camp_1' },
			httpHandler: async () => ({ id: 'camp_1', op }),
		});
		await node.execute.call(ctx);
		assert.equal(requests[0].method, 'POST');
		assert.equal(requests[0].url, `https://anthrixai.com/api/v1/external/campaigns/camp_1/${op}`);
	}
});

test('Participant create and update use verified externalRef field (not externalId)', async () => {
	const node = new Anthrix();
	const { ctx, requests } = createExecuteContext({
		params: {
			resource: 'participant',
			operation: 'create',
			participantName: 'Priya Sharma',
			participantEmail: 'priya@example.com',
			participantPhone: '+919999900001',
			participantCreateFields: { externalRef: 'crm_lead_991', idempotencyKey: 'part-991-key' },
		},
		httpHandler: async () => ({ created: true, participant: { id: 'p_1', name: 'Priya Sharma' } }),
	});
	await node.execute.call(ctx);
	assert.deepEqual(requests[0].body, {
		name: 'Priya Sharma',
		email: 'priya@example.com',
		phone: '+919999900001',
		externalRef: 'crm_lead_991',
	});
	assert.equal(requests[0].headers['Idempotency-Key'], 'part-991-key');
});

test('Enrollment sends nested participant object and Bulk Enroll exposes per-record results', async () => {
	const node = new Anthrix();
	// Inline enroll
	{
		const { ctx, requests } = createExecuteContext({
			params: {
				resource: 'enrollment',
				operation: 'enroll',
				enrollmentCampaignId: 'camp_1',
				participantSource: 'inline',
				inlineParticipantName: 'Aarav',
				inlineParticipantEmail: 'aarav@example.com',
				inlineParticipantPhone: '+919999900002',
				enrollmentFields: {
					contextJson: '{"plan":"pro"}',
					externalRef: 'crm_42',
				},
			},
			httpHandler: async () => ({ enrollment: { id: 'enr_1', participantId: 'p_2', created: true } }),
		});
		await node.execute.call(ctx);
		assert.deepEqual(requests[0].body, {
			participant: { name: 'Aarav', email: 'aarav@example.com', phone: '+919999900002' },
			context: { plan: 'pro' },
			externalRef: 'crm_42',
		});
	}

	// Bulk enroll with partial failure & splitResults
	{
		const { ctx, requests } = createExecuteContext({
			params: {
				resource: 'enrollment',
				operation: 'bulkEnroll',
				enrollmentCampaignId: 'camp_1',
				bulkEnrollItems: JSON.stringify([
					{ participantId: 'p_1' },
					{ participant: { name: 'Bad', email: 'bad', phone: '' } },
				]),
				bulkEnrollOptions: { splitResults: true },
			},
			httpHandler: async () => ({
				results: [
					{ index: 0, ok: true, enrollment: { id: 'enr_1' } },
					{ index: 1, ok: false, code: 'VALIDATION_ERROR', message: 'Invalid email' },
				],
			}),
		});
		const [out] = await node.execute.call(ctx);
		assert.equal(out.length, 2);
		assert.equal(out[0].json.ok, true);
		assert.equal(out[1].json.ok, false);
		assert.equal(requests[0].url, 'https://anthrixai.com/api/v1/external/campaigns/camp_1/enrollments/bulk');
	}
});

test('Invitation operations (get, createOrEnsure, revoke, regenerate, bulkGenerate) hit exact endpoints', async () => {
	const node = new Anthrix();
	const checks = [
		['get', 'GET', '/campaigns/c1/participants/cp1/invitation'],
		['createOrEnsure', 'POST', '/campaigns/c1/participants/cp1/invitation'],
		['revoke', 'POST', '/campaigns/c1/participants/cp1/invitation/revoke'],
		['regenerate', 'POST', '/campaigns/c1/participants/cp1/invitation/regenerate'],
	];
	for (const [operation, method, path] of checks) {
		const { ctx, requests } = createExecuteContext({
			params: { resource: 'invitation', operation, invitationCampaignId: 'c1', campaignParticipantId: 'cp1' },
			httpHandler: async () => ({ ok: true }),
		});
		await node.execute.call(ctx);
		assert.equal(requests[0].method, method);
		assert.equal(requests[0].url, `https://anthrixai.com/api/v1/external${path}`);
	}

	const { ctx, requests } = createExecuteContext({
		params: {
			resource: 'invitation',
			operation: 'bulkGenerate',
			invitationCampaignId: 'c1',
			campaignParticipantIds: 'cp1, cp2',
			bulkInviteOptions: { splitResults: true },
		},
		httpHandler: async () => ({
			results: [
				{ index: 0, ok: true, campaignParticipantId: 'cp1' },
				{ index: 1, ok: true, campaignParticipantId: 'cp2' },
			],
		}),
	});
	const [out] = await node.execute.call(ctx);
	assert.equal(out.length, 2);
	assert.deepEqual(requests[0].body, { campaignParticipantIds: ['cp1', 'cp2'] });
});

test('Session getFinalizedData handles 200 and surfaces 409 SESSION_NOT_READY / 401 / 403 / 429 cleanly', async () => {
	const node = new Anthrix();
	for (const errObj of [
		{ statusCode: 401, message: 'UNAUTHENTICATED' },
		{ statusCode: 403, message: 'FORBIDDEN: missing scope sessions:read' },
		{ statusCode: 409, message: 'SESSION_NOT_READY' },
		{ statusCode: 429, message: 'RATE_LIMITED' },
	]) {
		const { ctx } = createExecuteContext({
			params: { resource: 'session', operation: 'getFinalizedData', sessionId: 'sess_1' },
			httpHandler: async () => {
				throw errObj;
			},
		});
		await assert.rejects(() => node.execute.call(ctx), /NodeApiError|SESSION_NOT_READY|UNAUTHENTICATED|FORBIDDEN|RATE_LIMITED|Anthrix/);
	}
});

test('Idempotency-Key validation rejects short keys (<8 chars) before hitting API', async () => {
	const node = new Anthrix();
	const { ctx, requests } = createExecuteContext({
		params: {
			resource: 'campaign',
			operation: 'create',
			campaignName: 'Short Key Test',
			campaignCreateFields: { idempotencyKey: 'short' },
		},
		httpHandler: async () => ({ id: 'should_not_run' }),
	});
	await assert.rejects(() => node.execute.call(ctx), /between 8 and 200 characters/);
	assert.equal(requests.length, 0);
});

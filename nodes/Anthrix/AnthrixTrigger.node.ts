import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { anthrixApiRequest, extractRawBody } from './GenericFunctions';
import { BoundedReplayCache, decodeSigningSecret, verifyStandardWebhook } from './webhookVerification';

// Bounded in-memory replay cache per process (prevents duplicate webhook-id processing within TTL window)
export const triggerReplayCache = new BoundedReplayCache(5000);

interface AnthrixSubscription {
	id: string;
	destinationUrl?: string;
	url?: string;
	enabled?: boolean;
}

/**
 * Validate the credential-stored signing secret against Anthrix's rule for a
 * client-supplied `signingSecret`: `whsec_` + standard base64 of at least 24 bytes.
 * Returns the trimmed secret, or null when it is missing or invalid.
 */
export function clientSigningSecretOrNull(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!trimmed.startsWith('whsec_')) return null;
	try {
		const key = decodeSigningSecret(trimmed);
		const encoded = trimmed.slice('whsec_'.length);
		if (key.length < 24 || encoded !== key.toString('base64')) return null;
	} catch {
		return null;
	}
	return trimmed;
}

export class AnthrixTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Anthrix Trigger',
		name: 'anthrixTrigger',
		icon: { light: 'file:anthrix.svg', dark: 'file:anthrix.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts a workflow when an Anthrix digital human session reaches finalized data readiness (signed Standard Webhooks)',
		defaults: {
			name: 'Anthrix Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'anthrixApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Session Data Ready',
						value: 'session.data_ready',
						description: 'Triggered when finalized post-call session data is ready',
					},
				],
				default: 'session.data_ready',
				required: true,
			},
			{
				displayName: 'Subscription Management',
				name: 'subscriptionMode',
				type: 'options',
				noDataExpression: true,
				required: true,
				options: [
					{
						name: 'Manual (Pre-Configured Subscription)',
						value: 'manual',
						description:
							'Create the event destination in Anthrix and paste its one-time whsec_ signing secret into your encrypted Anthrix API credential',
					},
					{
						name: 'Automatic (External API Lifecycle)',
						value: 'automatic',
						description:
							'Register and clean up the subscription through the Anthrix External API, signing it with the Webhook Signing Secret stored in your encrypted Anthrix API credential (only the subscription ID is kept in workflow static data)',
					},
				],
				default: 'manual',
				description:
					'How the Anthrix event subscription is managed. Signing secrets are always read exclusively from your encrypted Anthrix API credential.',
			},
			{
				displayName: 'Agent ID',
				name: 'agentId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the Anthrix digital human agent to subscribe to',
				displayOptions: {
					show: {
						subscriptionMode: ['automatic'],
					},
				},
			},
			{
				displayName: 'Data Scope',
				name: 'dataScope',
				type: 'options',
				required: true,
				options: [
					{
						name: 'Answers',
						value: 'answers',
						description: 'Deliver captured structured answers and summary',
					},
					{
						name: 'Summary',
						value: 'summary',
						description: 'Deliver session summary only',
					},
				],
				default: 'answers',
				description: 'Payload scope requested from Anthrix',
				displayOptions: {
					show: {
						subscriptionMode: ['automatic'],
					},
				},
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Reject Replayed Events',
						name: 'rejectReplayedEvents',
						type: 'boolean',
						default: true,
						description:
							'Whether to reject duplicate webhook ID deliveries received within the replay protection window',
					},
					{
						displayName: 'Subscription Name',
						name: 'subscriptionName',
						type: 'string',
						default: '',
						placeholder: 'n8n Session Results',
						description: 'Optional label for the subscription shown in Anthrix (automatic mode only)',
					},
					{
						displayName: 'Timestamp Tolerance (Seconds)',
						name: 'timestampToleranceSeconds',
						type: 'number',
						typeOptions: {
							minValue: 30,
							maxValue: 3600,
						},
						default: 300,
						description: 'Maximum allowed age or clock skew in seconds for webhook-timestamp',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const mode = this.getNodeParameter('subscriptionMode', 'manual') as string;
				if (mode !== 'automatic') {
					return true;
				}

				const agentId = (this.getNodeParameter('agentId') as string).trim();
				if (!agentId) {
					throw new NodeOperationError(this.getNode(), 'Agent ID is required for automatic subscription management.');
				}

				const webhookUrl = this.getNodeWebhookUrl('default');
				const staticData = this.getWorkflowStaticData('node');

				const response = await anthrixApiRequest.call(this, 'GET', '/event-subscriptions', undefined, {
					agentId,
				});
				const subscriptions = Array.isArray(response.subscriptions)
					? (response.subscriptions as AnthrixSubscription[])
					: [];

				const existing = subscriptions.find(
					(sub) => (sub.destinationUrl || sub.url) === webhookUrl,
				);

				if (existing && existing.id) {
					// Store ONLY non-secret subscription metadata; never store signing secrets in workflowStaticData.
					staticData.subscriptionId = existing.id;
					staticData.destinationUrl = webhookUrl;
					return true;
				}

				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const mode = this.getNodeParameter('subscriptionMode', 'manual') as string;
				if (mode !== 'automatic') {
					return true;
				}

				const agentId = (this.getNodeParameter('agentId') as string).trim();
				const dataScope = this.getNodeParameter('dataScope', 'answers') as string;
				const options = this.getNodeParameter('options', {}) as IDataObject;
				const subscriptionName = ((options.subscriptionName as string | undefined) || '').trim();
				const webhookUrl = this.getNodeWebhookUrl('default');

				if (!webhookUrl) {
					throw new NodeOperationError(this.getNode(), 'Unable to determine n8n webhook URL for Anthrix subscription.');
				}

				// Automatic Mode requires the signing secret to live in the encrypted n8n credential.
				// It is sent to Anthrix as the subscription's client-supplied signingSecret, so Anthrix
				// signs deliveries with it and never returns a one-time secret (secretSource: 'client').
				const credentials = await this.getCredentials('anthrixApi');
				const signingSecret = clientSigningSecretOrNull(credentials.webhookSigningSecret);
				if (!signingSecret) {
					throw new NodeOperationError(
						this.getNode(),
						'Automatic Mode needs a Webhook Signing Secret in the Anthrix API credential: whsec_ followed by standard base64 of at least 24 random bytes. Generate one, save it in the credential, then activate again.',
					);
				}

				const body: IDataObject = {
					agentId,
					url: webhookUrl,
					dataScope,
					enabled: true,
					signingSecret,
				};
				if (subscriptionName) {
					body.name = subscriptionName;
				}

				const response = await anthrixApiRequest.call(this, 'POST', '/event-subscriptions', body);
				const subscription = response.subscription as AnthrixSubscription | undefined;

				if (response.secret !== undefined || response.secretSource !== 'client') {
					// The API did not confirm it adopted our secret (for example an older Anthrix version).
					// Deliveries would be signed with a secret we do not hold, so remove the subscription and fail clearly.
					let cleanupNote = '';
					if (subscription?.id) {
						try {
							await anthrixApiRequest.call(
								this,
								'DELETE',
								`/event-subscriptions/${encodeURIComponent(subscription.id)}`,
							);
						} catch {
							cleanupNote =
								' The new subscription could not be removed automatically; delete it in Anthrix under Integrations.';
						}
					}
					throw new NodeOperationError(
						this.getNode(),
						`Anthrix did not accept the client-supplied signing secret for this subscription. Use Manual Mode, or check that the Anthrix API supports signingSecret.${cleanupNote}`,
					);
				}

				if (!subscription || !subscription.id) {
					throw new NodeOperationError(
						this.getNode(),
						'Anthrix did not return a subscription ID when creating the event subscription.',
					);
				}

				// SECURITY: Intentionally persist ONLY the non-secret subscriptionId and destinationUrl.
				// Never store response.secret in workflowStaticData because n8n stores staticData as unencrypted JSON.
				const staticData = this.getWorkflowStaticData('node');
				staticData.subscriptionId = subscription.id;
				staticData.destinationUrl = webhookUrl;

				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const mode = this.getNodeParameter('subscriptionMode', 'manual') as string;
				if (mode !== 'automatic') {
					return true;
				}

				const staticData = this.getWorkflowStaticData('node');
				const subscriptionId = staticData.subscriptionId as string | undefined;

				if (!subscriptionId) {
					return true;
				}

				try {
					await anthrixApiRequest.call(
						this,
						'DELETE',
						`/event-subscriptions/${encodeURIComponent(subscriptionId)}`,
					);
				} catch (error) {
					const httpCode = (error as { httpCode?: string | number }).httpCode;
					if (String(httpCode) !== '404') {
						throw new NodeApiError(this.getNode(), error as JsonObject);
					}
				}

				delete staticData.subscriptionId;
				delete staticData.destinationUrl;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const credentials = await this.getCredentials('anthrixApi');
		const signingSecret = (credentials.webhookSigningSecret as string | undefined) || '';

		const rawBody = extractRawBody(req);
		if (!rawBody) {
			res.status(400).json({
				error: 'RAW_BODY_UNAVAILABLE',
				message: 'Raw request body is unavailable for cryptographic signature verification.',
			});
			return { noWebhookResponse: true };
		}

		const options = this.getNodeParameter('options', {}) as IDataObject;
		const toleranceSeconds =
			typeof options.timestampToleranceSeconds === 'number'
				? options.timestampToleranceSeconds
				: 300;
		const rejectReplays =
			typeof options.rejectReplayedEvents === 'boolean'
				? options.rejectReplayedEvents
				: true;

		const verification = verifyStandardWebhook({
			secret: signingSecret,
			rawBody,
			headers: (req.headers || {}) as Record<string, string | string[] | undefined>,
			toleranceSeconds,
			replayCache: triggerReplayCache,
			rejectReplays,
		});

		if (!verification.ok) {
			res.status(verification.statusCode).json({
				error: verification.code,
				message: verification.message,
			});
			return { noWebhookResponse: true };
		}

		let payload: IDataObject;
		try {
			const parsed: unknown = JSON.parse(rawBody.toString('utf8'));
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
				res.status(400).json({
					error: 'INVALID_JSON_PAYLOAD',
					message: 'Verified webhook body must be a JSON object.',
				});
				return { noWebhookResponse: true };
			}
			payload = parsed as IDataObject;
		} catch {
			res.status(400).json({
				error: 'INVALID_JSON_PAYLOAD',
				message: 'Verified webhook body is not a valid JSON object.',
			});
			return { noWebhookResponse: true };
		}

		const expectedEvent = this.getNodeParameter('event', 'session.data_ready') as string;
		if (payload.type && payload.type !== expectedEvent) {
			return {
				webhookResponse: { ok: true, ignored: true },
			};
		}

		const output: IDataObject = {
			...payload,
			_anthrixDelivery: {
				webhookId: verification.webhookId,
				timestamp: verification.timestampSeconds,
				verified: true,
			},
		};

		return {
			workflowData: [this.helpers.returnJsonArray(output)],
		};
	}
}

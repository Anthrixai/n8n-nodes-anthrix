import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import {
	anthrixApiRequest,
	anthrixApiRequestAllItems,
	parseJsonField,
	validateIdempotencyKey,
} from './GenericFunctions';

export class Anthrix implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Anthrix',
		name: 'anthrix',
		icon: { light: 'file:anthrix.svg', dark: 'file:anthrix.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Manage Anthrix AI digital human agents, campaigns, participants, enrollments, invitations, and finalized sessions',
		defaults: {
			name: 'Anthrix',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'anthrixApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Agent',
						value: 'agent',
					},
					{
						name: 'Campaign',
						value: 'campaign',
					},
					{
						name: 'Enrollment',
						value: 'enrollment',
					},
					{
						name: 'Invitation',
						value: 'invitation',
					},
					{
						name: 'Participant',
						value: 'participant',
					},
					{
						name: 'Session',
						value: 'session',
					},
				],
				default: 'campaign',
			},

			// ----------------------------------
			//         Agent Operations
			// ----------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['agent'],
					},
				},
				options: [
					{
						name: 'Get',
						value: 'get',
						action: 'Get an agent',
						description: 'Retrieve a single Anthrix digital human agent by ID',
					},
					{
						name: 'Get Many',
						value: 'list',
						action: 'Get many agents',
						description: 'List available Anthrix digital human agents',
					},
				],
				default: 'list',
			},

			// ----------------------------------
			//         Campaign Operations
			// ----------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['campaign'],
					},
				},
				options: [
					{
						name: 'Complete',
						value: 'complete',
						action: 'Complete a campaign',
						description: 'Mark a campaign as completed',
					},
					{
						name: 'Create',
						value: 'create',
						action: 'Create a campaign',
						description: 'Create a new campaign',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a campaign',
						description: 'Retrieve a campaign by ID',
					},
					{
						name: 'Get Many',
						value: 'list',
						action: 'Get many campaigns',
						description: 'List campaigns in the workspace',
					},
					{
						name: 'Launch',
						value: 'launch',
						action: 'Launch a campaign',
						description: 'Launch a ready campaign',
					},
					{
						name: 'Pause',
						value: 'pause',
						action: 'Pause a campaign',
						description: 'Pause an active campaign',
					},
					{
						name: 'Pin Agent',
						value: 'pinAgent',
						action: 'Pin an agent to a campaign',
						description: 'Pin a published digital human agent to a campaign',
					},
					{
						name: 'Resume',
						value: 'resume',
						action: 'Resume a campaign',
						description: 'Resume a paused campaign',
					},
					{
						name: 'Update',
						value: 'update',
						action: 'Update a campaign',
						description: 'Update campaign settings',
					},
				],
				default: 'list',
			},

			// ----------------------------------
			//         Enrollment Operations
			// ----------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['enrollment'],
					},
				},
				options: [
					{
						name: 'Bulk Enroll',
						value: 'bulkEnroll',
						action: 'Bulk enroll participants in a campaign',
						description: 'Enroll up to 100 participants in a campaign in one request',
					},
					{
						name: 'Enroll',
						value: 'enroll',
						action: 'Enroll a participant in a campaign',
						description: 'Enroll an existing or inline participant into a campaign',
					},
				],
				default: 'enroll',
			},

			// ----------------------------------
			//         Invitation Operations
			// ----------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['invitation'],
					},
				},
				options: [
					{
						name: 'Bulk Generate',
						value: 'bulkGenerate',
						action: 'Bulk generate invitations',
						description: 'Generate invitations for up to 100 enrolled campaign participants',
					},
					{
						name: 'Create or Ensure',
						value: 'createOrEnsure',
						action: 'Create or ensure an invitation',
						description: 'Create a new invitation or return the existing active invitation',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get an invitation',
						description: 'Retrieve the invitation for an enrolled campaign participant',
					},
					{
						name: 'Regenerate',
						value: 'regenerate',
						action: 'Regenerate an invitation',
						description: 'Revoke the previous invitation link and generate a fresh active link',
					},
					{
						name: 'Revoke',
						value: 'revoke',
						action: 'Revoke an invitation',
						description: 'Revoke an active invitation link',
					},
				],
				default: 'get',
			},

			// ----------------------------------
			//         Participant Operations
			// ----------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['participant'],
					},
				},
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a participant',
						description: 'Create a participant or return an existing match',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a participant',
						description: 'Retrieve a participant by ID',
					},
					{
						name: 'Get Many',
						value: 'list',
						action: 'Get many participants',
						description: 'List participants in the workspace',
					},
					{
						name: 'Update',
						value: 'update',
						action: 'Update a participant',
						description: 'Update participant details or external reference',
					},
				],
				default: 'list',
			},

			// ----------------------------------
			//         Session Operations
			// ----------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['session'],
					},
				},
				options: [
					{
						name: 'Get Finalized Data',
						value: 'getFinalizedData',
						action: 'Get finalized session data',
						description: 'Retrieve finalized post-call data for a completed session',
					},
					{
						name: 'Get Many',
						value: 'list',
						action: 'Get many sessions',
						description: 'List production conversation sessions',
					},
				],
				default: 'list',
			},

			// ----------------------------------
			//         Shared Pagination
			// ----------------------------------
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: {
					show: {
						operation: ['list'],
						resource: ['agent', 'campaign', 'participant', 'session'],
					},
				},
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: {
					minValue: 1,
					maxValue: 500,
				},
				default: 50,
				description: 'Max number of results to return',
				displayOptions: {
					show: {
						operation: ['list'],
						resource: ['agent', 'campaign', 'participant', 'session'],
						returnAll: [false],
					},
				},
			},

			// ----------------------------------
			//         Agent Fields
			// ----------------------------------
			{
				displayName: 'Agent ID',
				name: 'agentId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the Anthrix digital human agent',
				displayOptions: {
					show: {
						resource: ['agent'],
						operation: ['get'],
					},
				},
			},

			// ----------------------------------
			//         Campaign Fields
			// ----------------------------------
			{
				displayName: 'Campaign ID',
				name: 'campaignId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the Anthrix campaign',
				displayOptions: {
					show: {
						resource: ['campaign'],
						operation: ['get', 'update', 'pinAgent', 'launch', 'pause', 'resume', 'complete'],
					},
				},
			},
			{
				displayName: 'Campaign Name',
				name: 'campaignName',
				type: 'string',
				required: true,
				default: '',
				description: 'Name for the new campaign',
				displayOptions: {
					show: {
						resource: ['campaign'],
						operation: ['create'],
					},
				},
			},
			{
				displayName: 'Additional Fields',
				name: 'campaignCreateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						resource: ['campaign'],
						operation: ['create'],
					},
				},
				options: [
					{
						displayName: 'Description',
						name: 'description',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Optional stable key (8-200 characters) to safely deduplicate retries',
					},
					{
						displayName: 'Invitation TTL (Days)',
						name: 'invitationTtlDays',
						type: 'number',
						typeOptions: {
							minValue: 1,
							maxValue: 90,
						},
						default: 7,
					},
					{
						displayName: 'Max Attempts',
						name: 'maxAttempts',
						type: 'number',
						typeOptions: {
							minValue: 1,
							maxValue: 5,
						},
						default: 3,
					},
					{
						displayName: 'Max Session Duration (Seconds)',
						name: 'maxSessionDurationSec',
						type: 'number',
						typeOptions: {
							minValue: 60,
							maxValue: 1800,
						},
						default: 600,
					},
					{
						displayName: 'Queue Enabled',
						name: 'queueEnabled',
						type: 'boolean',
						default: false,
					},
					{
						displayName: 'Record Video',
						name: 'recordVideo',
						type: 'boolean',
						default: false,
					},
					{
						displayName: 'Retry After Completion',
						name: 'retryAfterCompletion',
						type: 'boolean',
						default: false,
					},
					{
						displayName: 'Scheduled End At',
						name: 'scheduledEndAt',
						type: 'dateTime',
						default: '',
						description: 'Optional ISO-8601 end date and time for the campaign',
					},
				],
			},
			{
				displayName: 'Filters',
				name: 'campaignListFilters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: {
					show: {
						resource: ['campaign'],
						operation: ['list'],
					},
				},
				options: [
					{
						displayName: 'Search Query',
						name: 'q',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'Active', value: 'ACTIVE' },
							{ name: 'All', value: 'all' },
							{ name: 'Archived', value: 'archived' },
							{ name: 'Completed', value: 'COMPLETED' },
							{ name: 'Draft', value: 'DRAFT' },
							{ name: 'Paused', value: 'PAUSED' },
							{ name: 'Ready', value: 'READY' },
						],
						default: 'all',
					},
				],
			},
			{
				displayName: 'Update Fields',
				name: 'campaignUpdateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						resource: ['campaign'],
						operation: ['update'],
					},
				},
				options: [
					{
						displayName: 'Description',
						name: 'description',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Max Session Duration (Seconds)',
						name: 'maxSessionDurationSec',
						type: 'number',
						typeOptions: {
							minValue: 60,
							maxValue: 1800,
						},
						default: 600,
					},
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Queue Enabled',
						name: 'queueEnabled',
						type: 'boolean',
						default: false,
					},
				],
			},
			{
				displayName: 'Agent ID to Pin',
				name: 'pinAgentId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the published Anthrix digital human agent to pin to this campaign',
				displayOptions: {
					show: {
						resource: ['campaign'],
						operation: ['pinAgent'],
					},
				},
			},

			// ----------------------------------
			//         Participant Fields
			// ----------------------------------
			{
				displayName: 'Participant ID',
				name: 'participantId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the Anthrix participant',
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['get', 'update'],
					},
				},
			},
			{
				displayName: 'Name',
				name: 'participantName',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['create'],
					},
				},
			},
			{
				displayName: 'Email',
				name: 'participantEmail',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'name@example.com',
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['create'],
					},
				},
			},
			{
				displayName: 'Phone',
				name: 'participantPhone',
				type: 'string',
				required: true,
				default: '',
				placeholder: '+15551234567',
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['create'],
					},
				},
			},
			{
				displayName: 'Additional Fields',
				name: 'participantCreateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['create'],
					},
				},
				options: [
					{
						displayName: 'External Reference',
						name: 'externalRef',
						type: 'string',
						default: '',
						description: 'Optional external CRM or system ID (single token, up to 200 characters, no whitespace)',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Optional stable key (8-200 characters) to safely deduplicate retries',
					},
				],
			},
			{
				displayName: 'Filters',
				name: 'participantListFilters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['list'],
					},
				},
				options: [
					{
						displayName: 'Search Query',
						name: 'q',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Sort',
						name: 'sort',
						type: 'options',
						options: [
							{ name: 'Created', value: 'created' },
							{ name: 'Name', value: 'name' },
						],
						default: 'created',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'Active', value: 'active' },
							{ name: 'All', value: 'all' },
							{ name: 'Archived', value: 'archived' },
						],
						default: 'active',
					},
				],
			},
			{
				displayName: 'Update Fields',
				name: 'participantUpdateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						resource: ['participant'],
						operation: ['update'],
					},
				},
				options: [
					{
						displayName: 'Email',
						name: 'email',
						type: 'string',
						placeholder: 'name@email.com',
						default: '',
					},
					{
						displayName: 'External Reference',
						name: 'externalRef',
						type: 'string',
						default: '',
						description: 'External CRM or system ID (single token, up to 200 characters, no whitespace)',
					},
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Phone',
						name: 'phone',
						type: 'string',
						default: '',
					},
				],
			},

			// ----------------------------------
			//         Enrollment Fields
			// ----------------------------------
			{
				displayName: 'Campaign ID',
				name: 'enrollmentCampaignId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the campaign to enroll participants into',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll', 'bulkEnroll'],
					},
				},
			},
			{
				displayName: 'Participant Source',
				name: 'participantSource',
				type: 'options',
				required: true,
				options: [
					{
						name: 'Existing Participant ID',
						value: 'existing',
					},
					{
						name: 'Inline Participant Details',
						value: 'inline',
					},
				],
				default: 'existing',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll'],
					},
				},
			},
			{
				displayName: 'Participant ID',
				name: 'enrollParticipantId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll'],
						participantSource: ['existing'],
					},
				},
			},
			{
				displayName: 'Participant Name',
				name: 'inlineParticipantName',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll'],
						participantSource: ['inline'],
					},
				},
			},
			{
				displayName: 'Participant Email',
				name: 'inlineParticipantEmail',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll'],
						participantSource: ['inline'],
					},
				},
			},
			{
				displayName: 'Participant Phone',
				name: 'inlineParticipantPhone',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll'],
						participantSource: ['inline'],
					},
				},
			},
			{
				displayName: 'Additional Fields',
				name: 'enrollmentFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['enroll'],
					},
				},
				options: [
					{
						displayName: 'Context (JSON)',
						name: 'contextJson',
						type: 'json',
						default: '{}',
						description: 'Key-value string object passed as participant context for the session',
					},
					{
						displayName: 'External Reference',
						name: 'externalRef',
						type: 'string',
						default: '',
						description: 'Optional external CRM or system ID (single token, up to 200 characters)',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Optional stable key (8-200 characters) to safely deduplicate retries',
					},
				],
			},
			{
				displayName: 'Enrollment Items (JSON Array)',
				name: 'bulkEnrollItems',
				type: 'json',
				required: true,
				default: '[]',
				description:
					'Array of up to 100 enrollment objects, each with participantId or nested participant ({ name, email, phone }), plus optional context and externalRef',
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['bulkEnroll'],
					},
				},
			},
			{
				displayName: 'Options',
				name: 'bulkEnrollOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['enrollment'],
						operation: ['bulkEnroll'],
					},
				},
				options: [
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Optional stable key (8-200 characters) to safely deduplicate retries',
					},
					{
						displayName: 'Split Per-Record Results',
						name: 'splitResults',
						type: 'boolean',
						default: false,
						description: 'Whether to emit each per-record result as a separate n8n output item',
					},
				],
			},

			// ----------------------------------
			//         Invitation Fields
			// ----------------------------------
			{
				displayName: 'Campaign ID',
				name: 'invitationCampaignId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the campaign',
				displayOptions: {
					show: {
						resource: ['invitation'],
						operation: ['get', 'createOrEnsure', 'revoke', 'regenerate', 'bulkGenerate'],
					},
				},
			},
			{
				displayName: 'Campaign Participant ID',
				name: 'campaignParticipantId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the enrollment record (enrollment ID)',
				displayOptions: {
					show: {
						resource: ['invitation'],
						operation: ['get', 'createOrEnsure', 'revoke', 'regenerate'],
					},
				},
			},
			{
				displayName: 'Additional Fields',
				name: 'invitationCreateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						resource: ['invitation'],
						operation: ['createOrEnsure'],
					},
				},
				options: [
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Optional stable key (8-200 characters) to safely deduplicate retries',
					},
				],
			},
			{
				displayName: 'Campaign Participant IDs',
				name: 'campaignParticipantIds',
				type: 'string',
				required: true,
				default: '',
				description: 'Comma-separated list or JSON array of up to 100 campaignParticipantId UUIDs',
				displayOptions: {
					show: {
						resource: ['invitation'],
						operation: ['bulkGenerate'],
					},
				},
			},
			{
				displayName: 'Options',
				name: 'bulkInviteOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['invitation'],
						operation: ['bulkGenerate'],
					},
				},
				options: [
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Optional stable key (8-200 characters) to safely deduplicate retries',
					},
					{
						displayName: 'Split Per-Record Results',
						name: 'splitResults',
						type: 'boolean',
						default: false,
						description: 'Whether to emit each per-record result as a separate n8n output item',
					},
				],
			},

			// ----------------------------------
			//         Session Fields
			// ----------------------------------
			{
				displayName: 'Session ID',
				name: 'sessionId',
				type: 'string',
				required: true,
				default: '',
				description: 'UUID of the production conversation session',
				displayOptions: {
					show: {
						resource: ['session'],
						operation: ['getFinalizedData'],
					},
				},
			},
			{
				displayName: 'Filters',
				name: 'sessionListFilters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: {
					show: {
						resource: ['session'],
						operation: ['list'],
					},
				},
				options: [
					{
						displayName: 'Agent ID',
						name: 'agentId',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Campaign ID',
						name: 'campaignId',
						type: 'string',
						default: '',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		for (let i = 0; i < items.length; i++) {
			try {
				let responseData: IDataObject | IDataObject[];

				if (resource === 'agent') {
					if (operation === 'list') {
						const returnAll = this.getNodeParameter('returnAll', i) as boolean;
						const limit = returnAll ? 0 : (this.getNodeParameter('limit', i) as number);
						responseData = await anthrixApiRequestAllItems.call(
							this,
							'items',
							'/agents',
							{},
							returnAll,
							limit,
						);
					} else if (operation === 'get') {
						const agentId = (this.getNodeParameter('agentId', i) as string).trim();
						responseData = await anthrixApiRequest.call(
							this,
							'GET',
							`/agents/${encodeURIComponent(agentId)}`,
						);
					} else {
						throw new NodeOperationError(this.getNode(), `Unsupported agent operation: ${operation}`, { itemIndex: i });
					}
				} else if (resource === 'campaign') {
					if (operation === 'create') {
						const name = (this.getNodeParameter('campaignName', i) as string).trim();
						const fields = this.getNodeParameter('campaignCreateFields', i, {}) as IDataObject;
						const body: IDataObject = { name };
						if (fields.description) body.description = fields.description;
						if (fields.invitationTtlDays !== undefined) body.invitationTtlDays = fields.invitationTtlDays;
						if (fields.scheduledEndAt) body.scheduledEndAt = fields.scheduledEndAt;
						if (fields.maxAttempts !== undefined) body.maxAttempts = fields.maxAttempts;
						if (fields.maxSessionDurationSec !== undefined) body.maxSessionDurationSec = fields.maxSessionDurationSec;
						if (fields.retryAfterCompletion !== undefined) body.retryAfterCompletion = fields.retryAfterCompletion;
						if (fields.recordVideo !== undefined) body.recordVideo = fields.recordVideo;
						if (fields.queueEnabled !== undefined) body.queueEnabled = fields.queueEnabled;

						const idemKey = validateIdempotencyKey(this, fields.idempotencyKey as string | undefined, i);
						const headers = idemKey ? { 'Idempotency-Key': idemKey } : undefined;
						responseData = await anthrixApiRequest.call(this, 'POST', '/campaigns', body, undefined, headers);
					} else if (operation === 'list') {
						const returnAll = this.getNodeParameter('returnAll', i) as boolean;
						const limit = returnAll ? 0 : (this.getNodeParameter('limit', i) as number);
						const filters = this.getNodeParameter('campaignListFilters', i, {}) as IDataObject;
						const qs: IDataObject = {};
						if (filters.q) qs.q = filters.q;
						if (filters.status) qs.status = filters.status;
						responseData = await anthrixApiRequestAllItems.call(
							this,
							'campaigns',
							'/campaigns',
							qs,
							returnAll,
							limit,
						);
					} else if (operation === 'get') {
						const campaignId = (this.getNodeParameter('campaignId', i) as string).trim();
						responseData = await anthrixApiRequest.call(this, 'GET', `/campaigns/${encodeURIComponent(campaignId)}`);
					} else if (operation === 'update') {
						const campaignId = (this.getNodeParameter('campaignId', i) as string).trim();
						const fields = this.getNodeParameter('campaignUpdateFields', i, {}) as IDataObject;
						const body: IDataObject = {};
						if (fields.name !== undefined && fields.name !== '') body.name = fields.name;
						if (fields.description !== undefined) body.description = fields.description;
						if (fields.queueEnabled !== undefined) body.queueEnabled = fields.queueEnabled;
						if (fields.maxSessionDurationSec !== undefined) body.maxSessionDurationSec = fields.maxSessionDurationSec;
						responseData = await anthrixApiRequest.call(this, 'PATCH', `/campaigns/${encodeURIComponent(campaignId)}`, body);
					} else if (operation === 'pinAgent') {
						const campaignId = (this.getNodeParameter('campaignId', i) as string).trim();
						const agentId = (this.getNodeParameter('pinAgentId', i) as string).trim();
						responseData = await anthrixApiRequest.call(this, 'POST', `/campaigns/${encodeURIComponent(campaignId)}/pin`, {
							agentId,
						});
					} else if (operation === 'launch' || operation === 'pause' || operation === 'resume' || operation === 'complete') {
						const campaignId = (this.getNodeParameter('campaignId', i) as string).trim();
						responseData = await anthrixApiRequest.call(
							this,
							'POST',
							`/campaigns/${encodeURIComponent(campaignId)}/${operation}`,
						);
					} else {
						throw new NodeOperationError(this.getNode(), `Unsupported campaign operation: ${operation}`, { itemIndex: i });
					}
				} else if (resource === 'participant') {
					if (operation === 'create') {
						const name = (this.getNodeParameter('participantName', i) as string).trim();
						const email = (this.getNodeParameter('participantEmail', i) as string).trim();
						const phone = (this.getNodeParameter('participantPhone', i) as string).trim();
						const fields = this.getNodeParameter('participantCreateFields', i, {}) as IDataObject;
						const body: IDataObject = { name, email, phone };
						if (fields.externalRef) body.externalRef = (fields.externalRef as string).trim();
						const idemKey = validateIdempotencyKey(this, fields.idempotencyKey as string | undefined, i);
						const headers = idemKey ? { 'Idempotency-Key': idemKey } : undefined;
						responseData = await anthrixApiRequest.call(this, 'POST', '/participants', body, undefined, headers);
					} else if (operation === 'list') {
						const returnAll = this.getNodeParameter('returnAll', i) as boolean;
						const limit = returnAll ? 0 : (this.getNodeParameter('limit', i) as number);
						const filters = this.getNodeParameter('participantListFilters', i, {}) as IDataObject;
						const qs: IDataObject = {};
						if (filters.q) qs.q = filters.q;
						if (filters.status) qs.status = filters.status;
						if (filters.sort) qs.sort = filters.sort;
						responseData = await anthrixApiRequestAllItems.call(
							this,
							'participants',
							'/participants',
							qs,
							returnAll,
							limit,
						);
					} else if (operation === 'get') {
						const participantId = (this.getNodeParameter('participantId', i) as string).trim();
						responseData = await anthrixApiRequest.call(
							this,
							'GET',
							`/participants/${encodeURIComponent(participantId)}`,
						);
					} else if (operation === 'update') {
						const participantId = (this.getNodeParameter('participantId', i) as string).trim();
						const fields = this.getNodeParameter('participantUpdateFields', i, {}) as IDataObject;
						const body: IDataObject = {};
						if (fields.name) body.name = fields.name;
						if (fields.email) body.email = fields.email;
						if (fields.phone) body.phone = fields.phone;
						if (fields.externalRef) body.externalRef = (fields.externalRef as string).trim();
						responseData = await anthrixApiRequest.call(
							this,
							'PATCH',
							`/participants/${encodeURIComponent(participantId)}`,
							body,
						);
					} else {
						throw new NodeOperationError(this.getNode(), `Unsupported participant operation: ${operation}`, { itemIndex: i });
					}
				} else if (resource === 'enrollment') {
					const campaignId = (this.getNodeParameter('enrollmentCampaignId', i) as string).trim();
					if (operation === 'enroll') {
						const source = this.getNodeParameter('participantSource', i) as string;
						const fields = this.getNodeParameter('enrollmentFields', i, {}) as IDataObject;
						const body: IDataObject = {};

						if (source === 'existing') {
							body.participantId = (this.getNodeParameter('enrollParticipantId', i) as string).trim();
						} else {
							body.participant = {
								name: (this.getNodeParameter('inlineParticipantName', i) as string).trim(),
								email: (this.getNodeParameter('inlineParticipantEmail', i) as string).trim(),
								phone: (this.getNodeParameter('inlineParticipantPhone', i) as string).trim(),
							};
						}

						if (fields.contextJson) {
							const parsedContext = parseJsonField(this, fields.contextJson, 'Context (JSON)', i);
							if (parsedContext && typeof parsedContext === 'object' && !Array.isArray(parsedContext)) {
								if (Object.keys(parsedContext as IDataObject).length > 0) {
									body.context = parsedContext as IDataObject;
								}
							} else {
								throw new NodeOperationError(this.getNode(), 'Context (JSON) must be a JSON object.', { itemIndex: i });
							}
						}

						if (fields.externalRef) {
							body.externalRef = (fields.externalRef as string).trim();
						}

						const idemKey = validateIdempotencyKey(this, fields.idempotencyKey as string | undefined, i);
						const headers = idemKey ? { 'Idempotency-Key': idemKey } : undefined;
						responseData = await anthrixApiRequest.call(
							this,
							'POST',
							`/campaigns/${encodeURIComponent(campaignId)}/enrollments`,
							body,
							undefined,
							headers,
						);
					} else if (operation === 'bulkEnroll') {
						const rawItems = this.getNodeParameter('bulkEnrollItems', i);
						const parsedItems = parseJsonField(this, rawItems, 'Enrollment Items (JSON Array)', i);
						if (!Array.isArray(parsedItems) || parsedItems.length === 0 || parsedItems.length > 100) {
							throw new NodeOperationError(
								this.getNode(),
								'Enrollment Items must be a JSON array containing between 1 and 100 items.',
								{ itemIndex: i },
							);
						}
						const options = this.getNodeParameter('bulkEnrollOptions', i, {}) as IDataObject;
						const idemKey = validateIdempotencyKey(this, options.idempotencyKey as string | undefined, i);
						const headers = idemKey ? { 'Idempotency-Key': idemKey } : undefined;
						const result = await anthrixApiRequest.call(
							this,
							'POST',
							`/campaigns/${encodeURIComponent(campaignId)}/enrollments/bulk`,
							{ items: parsedItems },
							undefined,
							headers,
						);
						if (options.splitResults && Array.isArray(result.results)) {
							responseData = result.results as IDataObject[];
						} else {
							responseData = result;
						}
					} else {
						throw new NodeOperationError(this.getNode(), `Unsupported enrollment operation: ${operation}`, { itemIndex: i });
					}
				} else if (resource === 'invitation') {
					const campaignId = (this.getNodeParameter('invitationCampaignId', i) as string).trim();
					if (operation === 'bulkGenerate') {
						const rawIds = (this.getNodeParameter('campaignParticipantIds', i) as string).trim();
						let ids: string[];
						if (rawIds.startsWith('[')) {
							const parsed = parseJsonField(this, rawIds, 'Campaign Participant IDs', i);
							if (!Array.isArray(parsed)) {
								throw new NodeOperationError(this.getNode(), 'Campaign Participant IDs must be a JSON array or comma-separated list.', { itemIndex: i });
							}
							ids = parsed.map((v) => String(v).trim()).filter(Boolean);
						} else {
							ids = rawIds.split(',').map((v) => v.trim()).filter(Boolean);
						}
						if (ids.length === 0 || ids.length > 100) {
							throw new NodeOperationError(this.getNode(), 'Provide between 1 and 100 campaign participant IDs.', { itemIndex: i });
						}
						const options = this.getNodeParameter('bulkInviteOptions', i, {}) as IDataObject;
						const idemKey = validateIdempotencyKey(this, options.idempotencyKey as string | undefined, i);
						const headers = idemKey ? { 'Idempotency-Key': idemKey } : undefined;
						const result = await anthrixApiRequest.call(
							this,
							'POST',
							`/campaigns/${encodeURIComponent(campaignId)}/invitations/bulk`,
							{ campaignParticipantIds: ids },
							undefined,
							headers,
						);
						if (options.splitResults && Array.isArray(result.results)) {
							responseData = result.results as IDataObject[];
						} else {
							responseData = result;
						}
					} else {
						const cpId = (this.getNodeParameter('campaignParticipantId', i) as string).trim();
						const basePath = `/campaigns/${encodeURIComponent(campaignId)}/participants/${encodeURIComponent(cpId)}/invitation`;
						if (operation === 'get') {
							responseData = await anthrixApiRequest.call(this, 'GET', basePath);
						} else if (operation === 'createOrEnsure') {
							const fields = this.getNodeParameter('invitationCreateFields', i, {}) as IDataObject;
							const idemKey = validateIdempotencyKey(this, fields.idempotencyKey as string | undefined, i);
							const headers = idemKey ? { 'Idempotency-Key': idemKey } : undefined;
							responseData = await anthrixApiRequest.call(this, 'POST', basePath, undefined, undefined, headers);
						} else if (operation === 'revoke') {
							responseData = await anthrixApiRequest.call(this, 'POST', `${basePath}/revoke`);
						} else if (operation === 'regenerate') {
							responseData = await anthrixApiRequest.call(this, 'POST', `${basePath}/regenerate`);
						} else {
							throw new NodeOperationError(this.getNode(), `Unsupported invitation operation: ${operation}`, { itemIndex: i });
						}
					}
				} else if (resource === 'session') {
					if (operation === 'list') {
						const returnAll = this.getNodeParameter('returnAll', i) as boolean;
						const limit = returnAll ? 0 : (this.getNodeParameter('limit', i) as number);
						const filters = this.getNodeParameter('sessionListFilters', i, {}) as IDataObject;
						const qs: IDataObject = {};
						if (filters.campaignId) qs.campaignId = (filters.campaignId as string).trim();
						if (filters.agentId) qs.agentId = (filters.agentId as string).trim();
						responseData = await anthrixApiRequestAllItems.call(
							this,
							'items',
							'/sessions',
							qs,
							returnAll,
							limit,
						);
					} else if (operation === 'getFinalizedData') {
						const sessionId = (this.getNodeParameter('sessionId', i) as string).trim();
						responseData = await anthrixApiRequest.call(
							this,
							'GET',
							`/sessions/${encodeURIComponent(sessionId)}`,
						);
					} else {
						throw new NodeOperationError(this.getNode(), `Unsupported session operation: ${operation}`, { itemIndex: i });
					}
				} else {
					throw new NodeOperationError(this.getNode(), `Unsupported resource: ${resource}`, { itemIndex: i });
				}

				const executionData = this.helpers.constructExecutionMetaData(
					this.helpers.returnJsonArray(responseData),
					{ itemData: { item: i } },
				);
				returnData.push(...executionData);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: {
							error: (error as Error).message,
						},
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error.message, { itemIndex: i });
				}
				throw new NodeApiError(this.getNode(), error as JsonObject);
			}
		}

		return [returnData];
	}
}

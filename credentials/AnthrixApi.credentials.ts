import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class AnthrixApi implements ICredentialType {
	name = 'anthrixApi';

	displayName = 'Anthrix API';

	icon = { light: 'file:../nodes/Anthrix/anthrix.svg', dark: 'file:../nodes/Anthrix/anthrix.dark.svg' } as const;

	documentationUrl = 'https://github.com/Anthrixai/n8n-nodes-anthrix#authentication';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			required: true,
			placeholder: 'ax_live_...',
			description:
				'Anthrix External API key (starts with ax_live_). Your workspace is automatically resolved from the key. Required scopes depend on operations: agents:read, campaigns:read, campaigns:write, participants:read, participants:write, invitations:read, invitations:write, sessions:read, events:manage.',
		},
		{
			displayName: 'API Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://anthrixai.com/api/v1/external',
			required: true,
			description: 'Base URL for the Anthrix External API.',
		},
		{
			displayName: 'Webhook Signing Secret',
			name: 'webhookSigningSecret',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			required: false,
			placeholder: 'whsec_...',
			description:
				'Standard Webhooks signing secret (whsec_ followed by standard base64 of at least 24 bytes) used by the Anthrix Trigger node to verify incoming event signatures. Required for the Trigger in both modes; in Automatic Mode it is also sent to Anthrix as the subscription signing secret. Stored encrypted by n8n.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/agents',
			qs: {
				page: 1,
				pageSize: 1,
			},
			method: 'GET',
		},
	};
}

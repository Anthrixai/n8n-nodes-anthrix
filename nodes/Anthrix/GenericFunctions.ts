import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export const DEFAULT_ANTHRIX_BASE_URL = 'https://anthrixai.com/api/v1/external';

export function normalizeBaseUrl(baseUrl: string | undefined): string {
	const trimmed = (baseUrl || DEFAULT_ANTHRIX_BASE_URL).trim();
	return trimmed.replace(/\/+$/, '');
}

export function validateIdempotencyKey(
	context: IExecuteFunctions,
	key: string | undefined,
	itemIndex: number,
): string | undefined {
	if (!key || !key.trim()) {
		return undefined;
	}
	const trimmed = key.trim();
	if (trimmed.length < 8 || trimmed.length > 200) {
		throw new NodeOperationError(
			context.getNode(),
			'Idempotency-Key must be between 8 and 200 characters.',
			{ itemIndex },
		);
	}
	return trimmed;
}

export async function anthrixApiRequest(
	this: IExecuteFunctions | IHookFunctions | IWebhookFunctions,
	method: IHttpRequestMethods,
	endpoint: string,
	body?: IDataObject,
	qs?: IDataObject,
	extraHeaders?: IDataObject,
): Promise<IDataObject> {
	const credentials = await this.getCredentials('anthrixApi');
	const baseUrl = normalizeBaseUrl(credentials.baseUrl as string | undefined);
	const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}${normalizedEndpoint}`,
		json: true,
	};

	if (qs && Object.keys(qs).length > 0) {
		options.qs = qs;
	}

	if (body !== undefined && Object.keys(body).length > 0) {
		options.body = body;
	}

	if (extraHeaders && Object.keys(extraHeaders).length > 0) {
		options.headers = extraHeaders;
	}

	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'anthrixApi',
			options,
		)) as IDataObject;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

export async function anthrixApiRequestAllItems(
	this: IExecuteFunctions,
	propertyName: string,
	endpoint: string,
	qs: IDataObject,
	returnAll: boolean,
	limit: number,
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	let page = 1;
	const pageSize = returnAll ? 100 : Math.min(Math.max(limit, 1), 100);

	while (true) {
		const response = await anthrixApiRequest.call(this, 'GET', endpoint, undefined, {
			...qs,
			page,
			pageSize,
		});

		const items = Array.isArray(response[propertyName])
			? (response[propertyName] as IDataObject[])
			: [];

		results.push(...items);

		if (!returnAll && results.length >= limit) {
			return results.slice(0, limit);
		}

		const total = typeof response.total === 'number' ? response.total : undefined;
		if (items.length === 0 || items.length < pageSize) {
			break;
		}
		if (total !== undefined && results.length >= total) {
			break;
		}

		page += 1;
	}

	return results;
}

export function extractRawBody(req: unknown): Buffer | null {
	if (!req || typeof req !== 'object') {
		return null;
	}
	const rawBody = (req as { rawBody?: unknown }).rawBody;
	if (Buffer.isBuffer(rawBody)) {
		return rawBody;
	}
	if (typeof rawBody === 'string') {
		return Buffer.from(rawBody, 'utf8');
	}
	return null;
}

export function parseJsonField(
	context: IExecuteFunctions,
	value: unknown,
	fieldName: string,
	itemIndex: number,
): unknown {
	if (typeof value !== 'string') {
		return value;
	}
	try {
		return JSON.parse(value);
	} catch {
		throw new NodeOperationError(
			context.getNode(),
			`Invalid JSON provided for "${fieldName}".`,
			{ itemIndex },
		);
	}
}

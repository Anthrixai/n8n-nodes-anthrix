import { createHmac, timingSafeEqual } from 'crypto';

const SECRET_PREFIX = 'whsec_';
const DEFAULT_TOLERANCE_SECONDS = 300;
const DEFAULT_MAX_REPLAY_ENTRIES = 5000;

export class BoundedReplayCache {
	private readonly seen = new Map<string, number>();

	private readonly maxEntries: number;

	constructor(maxEntries = DEFAULT_MAX_REPLAY_ENTRIES) {
		this.maxEntries = maxEntries;
	}

	has(webhookId: string, nowSeconds: number): boolean {
		this.prune(nowSeconds);
		const expiresAt = this.seen.get(webhookId);
		return expiresAt !== undefined && expiresAt > nowSeconds;
	}

	record(webhookId: string, nowSeconds: number, ttlSeconds: number): void {
		this.prune(nowSeconds);
		while (this.seen.size >= this.maxEntries) {
			const oldestKey = this.seen.keys().next().value;
			if (oldestKey === undefined) break;
			this.seen.delete(oldestKey);
		}
		this.seen.set(webhookId, nowSeconds + ttlSeconds);
	}

	clear(): void {
		this.seen.clear();
	}

	get size(): number {
		return this.seen.size;
	}

	private prune(nowSeconds: number): void {
		for (const [id, expiresAt] of this.seen.entries()) {
			if (expiresAt <= nowSeconds) {
				this.seen.delete(id);
			}
		}
	}
}

export interface VerifyWebhookInput {
	secret: string;
	rawBody: Buffer | string;
	headers: Record<string, string | string[] | undefined>;
	nowSeconds?: number;
	toleranceSeconds?: number;
	replayCache?: BoundedReplayCache;
	rejectReplays?: boolean;
}

export type VerifyWebhookResult =
	| {
			ok: true;
			webhookId: string;
			timestampSeconds: number;
	  }
	| {
			ok: false;
			statusCode: 400 | 401;
			code: string;
			message: string;
	  };

function getHeader(
	headers: Record<string, string | string[] | undefined>,
	name: string,
): string | undefined {
	const target = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === target) {
			if (Array.isArray(value)) {
				return value[0];
			}
			return value;
		}
	}
	return undefined;
}

export function decodeSigningSecret(secret: string): Buffer {
	const trimmed = secret.trim();
	if (!trimmed) {
		throw new Error('Webhook signing secret is empty');
	}
	const rawBase64 = trimmed.startsWith(SECRET_PREFIX)
		? trimmed.slice(SECRET_PREFIX.length)
		: trimmed;
	if (!rawBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64)) {
		throw new Error('Webhook signing secret is not valid base64');
	}
	const key = Buffer.from(rawBase64, 'base64');
	if (key.length === 0) {
		throw new Error('Webhook signing secret decoded to empty key');
	}
	return key;
}

export function signStandardWebhook(
	secret: string,
	webhookId: string,
	timestampSeconds: number,
	rawBody: Buffer | string,
): string {
	const key = decodeSigningSecret(secret);
	const prefix = Buffer.from(`${webhookId}.${timestampSeconds}.`, 'utf8');
	const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
	const mac = createHmac('sha256', key).update(prefix).update(bodyBuf).digest('base64');
	return `v1,${mac}`;
}

export function verifyStandardWebhook(input: VerifyWebhookInput): VerifyWebhookResult {
	const {
		secret,
		rawBody,
		headers,
		toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
		replayCache,
		rejectReplays = true,
	} = input;

	if (!secret || !secret.trim()) {
		return {
			ok: false,
			statusCode: 401,
			code: 'SIGNING_SECRET_NOT_CONFIGURED',
			message:
				'Webhook signing secret is not configured in the Anthrix API credential. Unsigned requests are rejected.',
		};
	}

	let key: Buffer;
	try {
		key = decodeSigningSecret(secret);
	} catch {
		return {
			ok: false,
			statusCode: 401,
			code: 'INVALID_SIGNING_SECRET',
			message: 'Configured webhook signing secret is malformed.',
		};
	}

	const webhookId = getHeader(headers, 'webhook-id')?.trim();
	const timestampHeader = getHeader(headers, 'webhook-timestamp')?.trim();
	const signatureHeader = getHeader(headers, 'webhook-signature')?.trim();

	if (!webhookId || !timestampHeader || !signatureHeader) {
		return {
			ok: false,
			statusCode: 401,
			code: 'MISSING_SIGNATURE_HEADERS',
			message:
				'Missing required Standard Webhooks headers (webhook-id, webhook-timestamp, webhook-signature).',
		};
	}

	if (!/^\d+$/.test(timestampHeader)) {
		return {
			ok: false,
			statusCode: 400,
			code: 'INVALID_TIMESTAMP',
			message: 'Header webhook-timestamp must be a Unix timestamp in seconds.',
		};
	}

	const timestampSeconds = Number.parseInt(timestampHeader, 10);
	const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);

	if (!Number.isSafeInteger(timestampSeconds) || Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
		return {
			ok: false,
			statusCode: 401,
			code: 'TIMESTAMP_OUT_OF_TOLERANCE',
			message: `Webhook timestamp is outside the allowed ${toleranceSeconds}-second tolerance window.`,
		};
	}

	const prefix = Buffer.from(`${webhookId}.${timestampHeader}.`, 'utf8');
	const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
	const expectedDigest = createHmac('sha256', key).update(prefix).update(bodyBuf).digest();

	const tokens = signatureHeader.split(/\s+/).filter(Boolean);
	let matched = false;

	for (const token of tokens) {
		const commaIdx = token.indexOf(',');
		if (commaIdx <= 0) continue;
		const version = token.slice(0, commaIdx);
		const sigB64 = token.slice(commaIdx + 1);
		if (version !== 'v1' || !sigB64) continue;
		if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sigB64)) continue;

		const candidateDigest = Buffer.from(sigB64, 'base64');
		if (candidateDigest.length === expectedDigest.length && timingSafeEqual(candidateDigest, expectedDigest)) {
			matched = true;
			break;
		}
	}

	if (!matched) {
		return {
			ok: false,
			statusCode: 401,
			code: 'INVALID_SIGNATURE',
			message: 'Webhook signature verification failed.',
		};
	}

	if (rejectReplays && replayCache) {
		if (replayCache.has(webhookId, nowSeconds)) {
			return {
				ok: false,
				statusCode: 401,
				code: 'REPLAYED_WEBHOOK_ID',
				message: 'Duplicate webhook-id detected within the replay protection window.',
			};
		}
		replayCache.record(webhookId, nowSeconds, Math.max(toleranceSeconds * 2, 600));
	}

	return {
		ok: true,
		webhookId,
		timestampSeconds,
	};
}

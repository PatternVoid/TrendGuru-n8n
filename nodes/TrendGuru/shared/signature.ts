import { createHmac, timingSafeEqual } from 'crypto';

export const SIGNATURE_HEADER = 'trendguru-signature';
export const DEFAULT_TOLERANCE_SECONDS = 300;

export type SignatureFailure =
	| 'missing_header'
	| 'malformed_header'
	| 'missing_secret'
	| 'stale_timestamp'
	| 'mismatch';

export interface SignatureResult {
	valid: boolean;
	reason?: SignatureFailure;
	timestamp?: number;
}

export interface ParsedSignature {
	timestamp: string;
	signatures: string[];
}

export function parseSignatureHeader(header: string): ParsedSignature | null {
	let timestamp = '';
	const signatures: string[] = [];
	for (const part of header.split(',')) {
		const index = part.indexOf('=');
		if (index === -1) continue;
		const key = part.slice(0, index).trim();
		const value = part.slice(index + 1).trim();
		if (key === 't') timestamp = value;
		if (key === 'v1' && value) signatures.push(value.toLowerCase());
	}
	if (!/^\d{1,12}$/.test(timestamp) || !signatures.length) return null;
	if (signatures.some((signature) => !/^[0-9a-f]{64}$/.test(signature))) return null;
	return { timestamp, signatures };
}

export function signPayload(secret: string, timestamp: string | number, rawBody: string | Buffer) {
	const hmac = createHmac('sha256', secret);
	hmac.update(`${timestamp}.`);
	hmac.update(rawBody);
	return hmac.digest('hex');
}

export function verifySignature(input: {
	header: string | string[] | undefined;
	rawBody: string | Buffer;
	secret: string | undefined;
	toleranceSeconds?: number;
	nowMs?: number;
}): SignatureResult {
	const header = Array.isArray(input.header) ? input.header[0] : input.header;
	if (!header) return { valid: false, reason: 'missing_header' };
	if (!input.secret) return { valid: false, reason: 'missing_secret' };
	const parsed = parseSignatureHeader(header);
	if (!parsed) return { valid: false, reason: 'malformed_header' };
	const timestamp = Number(parsed.timestamp);
	const expected = Buffer.from(signPayload(input.secret, parsed.timestamp, input.rawBody), 'hex');
	const matches = parsed.signatures.some((signature) => {
		const given = Buffer.from(signature, 'hex');
		return given.length === expected.length && timingSafeEqual(given, expected);
	});
	if (!matches) return { valid: false, reason: 'mismatch', timestamp };
	const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
	if (tolerance > 0) {
		const now = Math.floor((input.nowMs ?? Date.now()) / 1000);
		if (Math.abs(now - timestamp) > tolerance) {
			return { valid: false, reason: 'stale_timestamp', timestamp };
		}
	}
	return { valid: true, timestamp };
}

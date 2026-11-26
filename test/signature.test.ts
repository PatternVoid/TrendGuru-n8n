import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import {
	parseSignatureHeader,
	signPayload,
	verifySignature,
} from '../nodes/TrendGuru/shared/signature';

const signingKey = ['whsec', 'unit', 'test', '0123456789abcdef'].join('_');
const body = JSON.stringify({ id: 'evt_1', object: 'event', type: 'post.failed', data: {} });
const now = 1_800_000_000;
const serverSignature = (ts: number, payload: string, key = signingKey) =>
	`t=${ts},v1=${createHmac('sha256', key).update(`${ts}.${payload}`).digest('hex')}`;

describe('verifySignature', () => {
	it('accepts a header built the way the TrendGuru server builds it', () => {
		const result = verifySignature({
			header: serverSignature(now, body),
			rawBody: Buffer.from(body),
			secret: signingKey,
			nowMs: now * 1000,
		});
		expect(result).toEqual({ valid: true, timestamp: now });
	});

	it('accepts a string body and an array header', () => {
		expect(
			verifySignature({
				header: [serverSignature(now, body)],
				rawBody: body,
				secret: signingKey,
				nowMs: (now + 299) * 1000,
			}).valid,
		).toBe(true);
	});

	it('refuses a tampered body', () => {
		const result = verifySignature({
			header: serverSignature(now, body),
			rawBody: Buffer.from(body.replace('post.failed', 'post.published')),
			secret: signingKey,
			nowMs: now * 1000,
		});
		expect(result.valid).toBe(false);
		expect(result.reason).toBe('mismatch');
	});

	it('refuses a tampered timestamp', () => {
		const header = serverSignature(now, body).replace(`t=${now}`, `t=${now + 1}`);
		expect(
			verifySignature({ header, rawBody: body, secret: signingKey, nowMs: now * 1000 }).reason,
		).toBe('mismatch');
	});

	it('refuses a stale timestamp and a timestamp from the future', () => {
		const header = serverSignature(now, body);
		expect(
			verifySignature({ header, rawBody: body, secret: signingKey, nowMs: (now + 301) * 1000 })
				.reason,
		).toBe('stale_timestamp');
		expect(
			verifySignature({ header, rawBody: body, secret: signingKey, nowMs: (now - 301) * 1000 })
				.reason,
		).toBe('stale_timestamp');
	});

	it('honours a custom tolerance and lets 0 turn the age check off', () => {
		const header = serverSignature(now, body);
		expect(
			verifySignature({
				header,
				rawBody: body,
				secret: signingKey,
				toleranceSeconds: 60,
				nowMs: (now + 61) * 1000,
			}).valid,
		).toBe(false);
		expect(
			verifySignature({
				header,
				rawBody: body,
				secret: signingKey,
				toleranceSeconds: 0,
				nowMs: (now + 86_400) * 1000,
			}).valid,
		).toBe(true);
	});

	it('refuses a signature made with another secret', () => {
		expect(
			verifySignature({
				header: serverSignature(now, body, 'whsec_other_0123456789abcdef'),
				rawBody: body,
				secret: signingKey,
				nowMs: now * 1000,
			}).reason,
		).toBe('mismatch');
	});

	it('refuses missing or malformed input', () => {
		expect(verifySignature({ header: undefined, rawBody: body, secret: signingKey }).reason).toBe(
			'missing_header',
		);
		expect(
			verifySignature({ header: 't=1,v1=abc', rawBody: body, secret: signingKey }).reason,
		).toBe('malformed_header');
		expect(
			verifySignature({ header: 'v1=' + 'a'.repeat(64), rawBody: body, secret: signingKey }).reason,
		).toBe('malformed_header');
		expect(
			verifySignature({ header: serverSignature(now, body), rawBody: body, secret: undefined })
				.reason,
		).toBe('missing_secret');
	});

	it('parses the header parts', () => {
		const signature = signPayload(signingKey, now, body);
		expect(parseSignatureHeader(` t=${now} , v1=${signature.toUpperCase()} `)).toEqual({
			timestamp: String(now),
			signatures: [signature],
		});
	});
});

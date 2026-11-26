import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import {
	describeTrendGuruError,
	errorOutput,
	parseTrendGuruError,
	trendGuruApiRequest,
	trendGuruApiRequestAllItems,
} from '../nodes/TrendGuru/shared/transport';
import { apiFailure, BASE, createContext } from './helpers';

describe('trendGuruApiRequest', () => {
	it('joins the base URL, cleans the query and signs with the credential', async () => {
		const { context, requests } = createContext({ respond: () => ({ object: 'list', data: [] }) });
		await trendGuruApiRequest.call(context, 'GET', '/posts', undefined, {
			status: ['failed', 'partial'],
			platform: [],
			q: '',
			accountId: undefined,
			limit: 10,
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].url).toBe(`${BASE}/posts`);
		expect(requests[0].qs).toEqual({ status: 'failed,partial', limit: 10 });
		expect(requests[0].body).toBeUndefined();
		expect(context.helpers.httpRequestWithAuthentication).toHaveBeenCalledWith(
			'trendGuruApi',
			expect.objectContaining({ method: 'GET', json: true }),
		);
	});

	it('maps a TrendGuru error envelope to a readable NodeApiError', async () => {
		const { context } = createContext({
			respond: () => {
				throw apiFailure(422, {
					type: 'invalid_request',
					code: 'invalid_targets',
					message: 'Some targets fail platform rules',
					details: { targets: [{ accountId: 'acc_1', valid: false }] },
					requestId: 'req_abc',
				});
			},
		});
		const failure = await trendGuruApiRequest.call(context, 'POST', '/posts', {}).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeApiError);
		expect(failure.message).toBe('Some targets fail platform rules');
		expect(failure.httpCode).toBe('422');
		expect(failure.description).toContain('Code: invalid_targets');
		expect(failure.description).toContain('Type: invalid_request');
		expect(failure.description).toContain('Request ID: req_abc');
		expect(failure.description).toContain("'Validate'");
		expect(failure.description).toContain('acc_1');
		expect(errorOutput(failure)).toEqual({
			error: 'Some targets fail platform rules',
			code: 'invalid_targets',
			type: 'invalid_request',
			status: 422,
			requestId: 'req_abc',
			details: { targets: [{ accountId: 'acc_1', valid: false }] },
		});
	});

	it('never puts the API key into the error text', async () => {
		const { context } = createContext({
			respond: () => {
				throw apiFailure(401, {
					type: 'authentication',
					code: 'unauthenticated',
					message: 'Missing or invalid API key',
					requestId: 'req_1',
				});
			},
		});
		const failure = await trendGuruApiRequest.call(context, 'GET', '/me').catch((e) => e);
		expect(`${failure.message} ${failure.description}`).not.toContain('tg_test_dummy');
	});
});

describe('parseTrendGuruError', () => {
	it('reads the envelope from a string body, a buffer and a nested cause', () => {
		const envelope = {
			error: {
				type: 'billing',
				code: 'insufficient_credits',
				message: 'No credits',
				status: 402,
				requestId: 'req_2',
			},
		};
		const fromString = parseTrendGuruError({
			response: { status: 402, data: JSON.stringify(envelope) },
		});
		const fromBuffer = parseTrendGuruError({
			response: { status: 402, body: Buffer.from(JSON.stringify(envelope)) },
		});
		const fromCause = parseTrendGuruError({
			message: 'x',
			cause: { response: { status: 402, data: envelope } },
		});
		for (const info of [fromString, fromBuffer, fromCause]) {
			expect(info).toMatchObject({
				code: 'insufficient_credits',
				type: 'billing',
				status: 402,
				requestId: 'req_2',
			});
		}
	});

	it('falls back to the transport message when there is no envelope', () => {
		const info = parseTrendGuruError(new Error('connect ECONNREFUSED'));
		expect(info).toMatchObject({ code: null, type: null, message: 'connect ECONNREFUSED' });
		expect(describeTrendGuruError(info)).toBe('');
	});

	it('shortens long details', () => {
		const text = describeTrendGuruError({
			type: 'invalid_request',
			code: 'validation_failed',
			message: 'm',
			status: 400,
			requestId: null,
			details: { issues: 'x'.repeat(5000) },
		});
		expect(text.length).toBeLessThan(1700);
		expect(text.endsWith('...')).toBe(true);
	});
});

describe('trendGuruApiRequestAllItems', () => {
	const pages: Record<string, unknown> = {
		first: { object: 'list', data: [{ id: 'p1' }, { id: 'p2' }], hasMore: true, nextCursor: 'c1' },
		c1: { object: 'list', data: [{ id: 'p3' }, { id: 'p4' }], hasMore: true, nextCursor: 'c2' },
		c2: { object: 'list', data: [{ id: 'p5' }], hasMore: false, nextCursor: null },
	};
	const respond = (request: { qs?: { cursor?: unknown } }) =>
		pages[String(request.qs?.cursor ?? 'first')];

	it('follows nextCursor until hasMore is false', async () => {
		const { context, requests } = createContext({ respond });
		const items = await trendGuruApiRequestAllItems.call(context, '/posts', { status: ['failed'] });
		expect(items.map((item) => item.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
		expect(requests.map((request) => request.qs)).toEqual([
			{ status: 'failed', limit: 100 },
			{ status: 'failed', limit: 100, cursor: 'c1' },
			{ status: 'failed', limit: 100, cursor: 'c2' },
		]);
	});

	it('stops at the limit and asks only for what is left', async () => {
		const { context, requests } = createContext({ respond });
		const items = await trendGuruApiRequestAllItems.call(context, '/posts', {}, 3);
		expect(items.map((item) => item.id)).toEqual(['p1', 'p2', 'p3']);
		expect(requests.map((request) => request.qs?.limit)).toEqual([3, 1]);
	});

	it('caps the page size at 100', async () => {
		const { context, requests } = createContext({ respond: () => ({ data: [], hasMore: false }) });
		await trendGuruApiRequestAllItems.call(context, '/posts', {}, 250);
		expect(requests[0].qs?.limit).toBe(100);
	});

	it('does not loop when the server repeats hasMore without a cursor', async () => {
		const { context, requests } = createContext({
			respond: () => ({ data: [{ id: 'p1' }], hasMore: true, nextCursor: null }),
		});
		const items = await trendGuruApiRequestAllItems.call(context, '/posts');
		expect(items).toHaveLength(1);
		expect(requests).toHaveLength(1);
	});
});

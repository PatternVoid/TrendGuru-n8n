import type { IDataObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { TrendGuru } from '../nodes/TrendGuru/TrendGuru.node';
import { apiFailure, BASE, createContext } from './helpers';

const run = async (options: Parameters<typeof createContext>[0]) => {
	const harness = createContext(options);
	const output = await new TrendGuru().execute.call(harness.context);
	return { ...harness, items: output[0] };
};

describe('post: create', () => {
	const params = {
		resource: 'post',
		operation: 'create',
		publishMode: 'now',
		text: 'Hello',
		accountIds: ['acc_ig', 'acc_yt'],
		media: { items: [{ source: 'url', url: 'https://example.com/a.mp4', type: 'auto' }] },
		additionalFields: {
			idempotencyKey: 'rss-item-0001',
			platformOptions: '{"youtube":{"title":"T","visibility":"public"}}',
		},
	};

	it('sends POST /posts with targets, per-network options and the Idempotency-Key header', async () => {
		const { requests, items } = await run({
			params,
			respond: (request) =>
				request.url.endsWith('/accounts')
					? {
							object: 'list',
							data: [
								{ id: 'acc_ig', platform: 'instagram' },
								{ id: 'acc_yt', platform: 'youtube' },
							],
						}
					: { object: 'post', id: 'pst_1', status: 'published' },
		});
		expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
			`GET ${BASE}/accounts`,
			`POST ${BASE}/posts`,
		]);
		expect(requests[1].body).toEqual({
			text: 'Hello',
			media: [{ url: 'https://example.com/a.mp4' }],
			targets: [
				{ accountId: 'acc_ig' },
				{ accountId: 'acc_yt', options: { title: 'T', visibility: 'public' } },
			],
			publishAt: 'now',
		});
		expect(requests[1].headers).toMatchObject({ 'Idempotency-Key': 'rss-item-0001' });
		expect(items).toEqual([
			{ json: { object: 'post', id: 'pst_1', status: 'published' }, pairedItem: { item: 0 } },
		]);
	});

	it('looks the accounts up once for many items and skips the lookup without option keys', async () => {
		const many = await run({
			params,
			items: 3,
			respond: (request) =>
				request.url.endsWith('/accounts') ? { data: [{ id: 'acc_yt', platform: 'youtube' }] } : {},
		});
		expect(many.requests.filter((request) => request.url.endsWith('/accounts'))).toHaveLength(1);
		const plain = await run({ params: { ...params, additionalFields: {} } });
		expect(plain.requests).toHaveLength(1);
		expect(plain.requests[0].headers).not.toHaveProperty('Idempotency-Key');
	});

	it('validates through POST /posts/validate without the idempotency header', async () => {
		const { requests } = await run({
			params: {
				...params,
				operation: 'validate',
				additionalFields: { idempotencyKey: 'abcdefgh' },
			},
			respond: () => ({ object: 'validation', valid: true, targets: [], accountIssues: [] }),
		});
		expect(requests[0].url).toBe(`${BASE}/posts/validate`);
		expect(requests[0].headers).not.toHaveProperty('Idempotency-Key');
	});

	it('reports unusable JSON as a NodeOperationError before any request', async () => {
		const harness = createContext({
			params: { ...params, additionalFields: { platformOptions: '{bad' } },
		});
		const failure = await new TrendGuru().execute.call(harness.context).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeOperationError);
		expect(failure.message).toContain('Platform Options');
		expect(harness.requests).toHaveLength(0);
	});
});

describe('post: other operations', () => {
	it('gets many posts with filters, Return All and the simplified shape', async () => {
		const { requests, items } = await run({
			params: {
				resource: 'post',
				operation: 'getAll',
				returnAll: true,
				simplify: true,
				filters: {
					status: ['failed', 'partial'],
					platform: ['tiktok'],
					from: '2026-01-01T00:00:00Z',
				},
			},
			respond: (request) =>
				request.qs?.cursor
					? { data: [{ id: 'p2', targets: [] }], hasMore: false, nextCursor: null }
					: { data: [{ id: 'p1', targets: [] }], hasMore: true, nextCursor: 'next' },
		});
		expect(requests[0].qs).toEqual({
			status: 'failed,partial',
			platform: 'tiktok',
			from: '2026-01-01T00:00:00.000Z',
			limit: 100,
		});
		expect(requests[1].qs?.cursor).toBe('next');
		expect(items.map((item) => item.json.id)).toEqual(['p1', 'p2']);
		expect(items[0].json).toHaveProperty('platforms');
	});

	it('honours the limit and returns raw posts when Simplify is off', async () => {
		const { requests, items } = await run({
			params: {
				resource: 'post',
				operation: 'getAll',
				returnAll: false,
				limit: 2,
				simplify: false,
			},
			respond: () => ({
				data: [
					{ id: 'p1', metadata: {} },
					{ id: 'p2', metadata: {} },
				],
				hasMore: true,
				nextCursor: 'more',
			}),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].qs).toEqual({ limit: 2 });
		expect(items[0].json).toEqual({ id: 'p1', metadata: {} });
	});

	it('routes get, retry and both delete variants', async () => {
		const calls: string[] = [];
		for (const extra of [
			{ operation: 'get', simplify: false },
			{ operation: 'retry' },
			{ operation: 'delete', fromPlatforms: false },
			{ operation: 'delete', fromPlatforms: true },
		]) {
			const { requests } = await run({ params: { resource: 'post', postId: 'pst 1', ...extra } });
			calls.push(`${requests[0].method} ${requests[0].url.replace(BASE, '')}`);
		}
		expect(calls).toEqual([
			'GET /posts/pst%201',
			'POST /posts/pst%201/retry',
			'DELETE /posts/pst%201',
			'DELETE /posts/pst%201/platform-copies',
		]);
	});

	it('refuses an empty post ID', async () => {
		const harness = createContext({ params: { resource: 'post', operation: 'get', postId: ' ' } });
		const failure = await new TrendGuru().execute.call(harness.context).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeOperationError);
		expect(harness.requests).toHaveLength(0);
	});
});

describe('failures', () => {
	const respond = (request: { body?: unknown }) => {
		if ((request.body as IDataObject | undefined)?.text === 'bad') {
			throw apiFailure(402, {
				type: 'billing',
				code: 'insufficient_credits',
				message: 'Not enough credits',
				details: { neededCredits: 2, availableCredits: 0 },
				requestId: 'req_9',
			});
		}
		return { id: 'pst_ok' };
	};
	const params = [
		{ resource: 'post', operation: 'create', publishMode: 'draft', text: 'bad' },
		{ resource: 'post', operation: 'create', publishMode: 'draft', text: 'good' },
	];

	it('throws a NodeApiError with the item index', async () => {
		const harness = createContext({ params, items: 2, respond });
		const failure = await new TrendGuru().execute.call(harness.context).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeApiError);
		expect(failure.message).toBe('Not enough credits');
		expect(failure.context.itemIndex).toBe(0);
		expect(failure.description).toContain('insufficient_credits');
	});

	it('keeps going with Continue On Fail and returns the TrendGuru fields', async () => {
		const { items } = await run({ params, items: 2, respond, continueOnFail: true });
		expect(items).toEqual([
			{
				json: {
					error: 'Not enough credits',
					code: 'insufficient_credits',
					type: 'billing',
					status: 402,
					requestId: 'req_9',
					details: { neededCredits: 2, availableCredits: 0 },
				},
				pairedItem: { item: 0 },
			},
			{ json: { id: 'pst_ok' }, pairedItem: { item: 1 } },
		]);
	});
});

describe('other resources', () => {
	it('lists accounts with filters and cuts to the limit', async () => {
		const { requests, items } = await run({
			params: {
				resource: 'account',
				operation: 'getAll',
				returnAll: false,
				limit: 1,
				simplify: true,
				filters: { platform: 'youtube', profileId: 'prf_1', status: '' },
			},
			respond: () => ({
				data: [
					{ id: 'a1', platform: 'youtube', settings: {} },
					{ id: 'a2', platform: 'youtube', settings: {} },
				],
				hasMore: false,
				nextCursor: null,
			}),
		});
		expect(requests[0].qs).toEqual({ platform: 'youtube', profileId: 'prf_1' });
		expect(items).toHaveLength(1);
		expect(items[0].json).not.toHaveProperty('settings');
	});

	it('expands accounts on profiles', async () => {
		const { requests } = await run({
			params: { resource: 'profile', operation: 'getAll', returnAll: true, includeAccounts: true },
			respond: () => ({ data: [{ id: 'prf_1' }] }),
		});
		expect(requests[0].url).toBe(`${BASE}/profiles`);
		expect(requests[0].qs).toEqual({ expand: 'accounts' });
	});

	it('reads account analytics per account and as totals', async () => {
		const report = {
			object: 'account_analytics',
			days: 7,
			totals: { followers: 30, posts: 4 },
			accounts: [
				{ account: { id: 'a1' }, current: { followers: 10 } },
				{ account: { id: 'a2' }, current: { followers: 20 } },
			],
		};
		const base = { resource: 'analytics', operation: 'getAccounts', days: 7 };
		const perAccount = await run({
			params: { ...base, accountIds: ['a1', 'a2'], output: 'accounts' },
			respond: () => report,
		});
		expect(perAccount.requests[0].url).toBe(`${BASE}/analytics/accounts`);
		expect(perAccount.requests[0].qs).toEqual({ days: 7, accountIds: 'a1,a2' });
		expect(perAccount.items.map((item) => (item.json.account as IDataObject).id)).toEqual([
			'a1',
			'a2',
		]);
		const totals = await run({
			params: { ...base, accountIds: [], output: 'totals' },
			respond: () => report,
		});
		expect(totals.requests[0].qs).toEqual({ days: 7 });
		expect(totals.items[0].json).toEqual({ days: 7, followers: 30, posts: 4 });
	});

	it('reads top posts from /analytics/content', async () => {
		const { requests, items } = await run({
			params: {
				resource: 'analytics',
				operation: 'getTopPosts',
				days: 14,
				sort: 'views',
				limit: 5,
				filters: { accountId: 'a1', source: 'trendguru' },
			},
			respond: () => ({ data: [{ id: 'c1' }, { id: 'c2' }] }),
		});
		expect(requests[0].url).toBe(`${BASE}/analytics/content`);
		expect(requests[0].qs).toEqual({
			days: 14,
			sort: 'views',
			limit: 5,
			accountId: 'a1',
			source: 'trendguru',
		});
		expect(items).toHaveLength(2);
	});

	it('reads usage from /billing/usage', async () => {
		const { requests } = await run({ params: { resource: 'usage', operation: 'get' } });
		expect(`${requests[0].method} ${requests[0].url}`).toBe(`GET ${BASE}/billing/usage`);
	});
});

describe('media: upload', () => {
	const created = {
		object: 'media',
		id: 'med_1',
		status: 'awaiting_upload',
		upload: {
			method: 'PUT',
			url: 'https://upload.example.test/api/v1/media/upload/token123',
			headers: { 'Content-Type': 'video/mp4' },
		},
	};

	it('creates the media record, then PUTs the bytes to upload.url without the API key', async () => {
		const buffer = Buffer.from('video-bytes');
		const { requests, plainRequests, items } = await run({
			params: { resource: 'media', operation: 'upload', binaryPropertyName: 'data', options: {} },
			binary: { fileName: 'clip.mp4', mimeType: 'video/mp4; codecs=avc1', data: 'x' },
			buffer,
			respond: () => created,
			respondPlain: () => JSON.stringify({ object: 'media', id: 'med_1', status: 'ready' }),
		});
		expect(requests[0].method).toBe('POST');
		expect(requests[0].url).toBe(`${BASE}/media`);
		expect(requests[0].body).toEqual({ filename: 'clip.mp4', contentType: 'video/mp4', size: 11 });
		expect(plainRequests).toHaveLength(1);
		expect(plainRequests[0].method).toBe('PUT');
		expect(plainRequests[0].url).toBe(created.upload.url);
		expect(plainRequests[0].headers).toMatchObject({
			'Content-Type': 'video/mp4',
			'Content-Length': 11,
		});
		expect(plainRequests[0].headers).not.toHaveProperty('Authorization');
		expect(plainRequests[0].body).toBe(buffer);
		expect(items[0].json).toEqual({ object: 'media', id: 'med_1', status: 'ready' });
	});

	it('streams files kept in external binary storage and honours the file name option', async () => {
		const { requests, plainRequests } = await run({
			params: {
				resource: 'media',
				operation: 'upload',
				binaryPropertyName: 'data',
				options: { filename: 'renamed.mov' },
			},
			binary: { id: 'filesystem:abc', fileName: 'clip.mp4', mimeType: 'video/quicktime' },
			respond: () => created,
		});
		expect(requests[0].body).toEqual({
			filename: 'renamed.mov',
			contentType: 'video/quicktime',
			size: 1234,
		});
		expect(plainRequests[0].body).toBe('stream-handle');
		expect(plainRequests[0].headers).toMatchObject({ 'Content-Length': 1234 });
	});

	it('maps a refused upload to the TrendGuru error', async () => {
		const harness = createContext({
			params: { resource: 'media', operation: 'upload', binaryPropertyName: 'data', options: {} },
			binary: { fileName: 'clip.mp4', mimeType: 'video/mp4' },
			buffer: Buffer.from('x'),
			respond: () => {
				throw apiFailure(400, {
					type: 'invalid_request',
					code: 'file_too_large',
					message: 'Files on the Free plan are limited to 50 MB.',
					details: { maxBytes: 52428800 },
					requestId: 'req_5',
				});
			},
		});
		const failure = await new TrendGuru().execute.call(harness.context).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeApiError);
		expect(failure.description).toContain('file_too_large');
		expect(harness.plainRequests).toHaveLength(0);
	});

	it('removes the pending media record when sending the bytes does not succeed', async () => {
		const harness = createContext({
			params: { resource: 'media', operation: 'upload', binaryPropertyName: 'data', options: {} },
			binary: { fileName: 'clip.mp4', mimeType: 'video/mp4' },
			buffer: Buffer.from('x'),
			respond: (request) => (request.method === 'POST' ? created : { deleted: true }),
			respondPlain: () => {
				throw apiFailure(400, {
					type: 'invalid_request',
					code: 'upload_expired',
					message: 'Upload URL expired',
				});
			},
		});
		const failure = await new TrendGuru().execute.call(harness.context).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeApiError);
		expect(failure.message).toBe('Upload URL expired');
		expect(harness.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
			`POST ${BASE}/media`,
			`DELETE ${BASE}/media/med_1`,
		]);
	});
});

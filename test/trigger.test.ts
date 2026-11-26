import { createHmac } from 'crypto';
import type { IDataObject, IHookFunctions, IWebhookFunctions } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { TrendGuruTrigger } from '../nodes/TrendGuru/TrendGuruTrigger.node';
import { apiFailure, BASE, createContext, node } from './helpers';

const hookUrl = 'https://n8n.example.test/webhook/abc/webhook';
const signingKey = ['whsec', 'unit', 'test', '0123456789abcdef'].join('_');
const methods = new TrendGuruTrigger().webhookMethods.default;
const hooks = (context: unknown) => context as IHookFunctions;

describe('subscription lifecycle', () => {
	it('creates the subscription and keeps the secret in the workflow static data', async () => {
		const { context, requests, staticData } = createContext({
			params: { events: ['post.failed', 'post.partial', 'post.failed'] },
			respond: () => ({ object: 'webhook', id: 'whk_1', secret: signingKey, hasSecret: true }),
		});
		expect(await methods.create.call(hooks(context))).toBe(true);
		expect(requests).toHaveLength(1);
		expect(`${requests[0].method} ${requests[0].url}`).toBe(`POST ${BASE}/webhooks`);
		expect(requests[0].body).toEqual({
			name: 'n8n: Alerts',
			url: hookUrl,
			events: ['post.failed', 'post.partial'],
		});
		expect(staticData).toEqual({
			webhookId: 'whk_1',
			webhookSecret: signingKey,
			webhookUrl: hookUrl,
			webhookEvents: ['post.failed', 'post.partial'],
		});
	});

	it('removes a subscription that came back without a secret', async () => {
		const { context, requests, staticData } = createContext({
			params: { events: ['*', 'post.failed'] },
			respond: (request) => (request.method === 'POST' ? { id: 'whk_2', hasSecret: true } : {}),
		});
		expect(await methods.create.call(hooks(context))).toBe(false);
		expect(requests[0].body).toMatchObject({ events: ['*'] });
		expect(`${requests[1].method} ${requests[1].url}`).toBe(`DELETE ${BASE}/webhooks/whk_2`);
		expect(staticData).toEqual({});
	});

	it('replaces a leftover subscription instead of leaking it', async () => {
		const { context, requests, staticData } = createContext({
			params: { events: ['post.failed'] },
			staticData: { webhookId: 'whk_old', webhookSecret: 'old' },
			respond: (request) =>
				request.method === 'POST' ? { id: 'whk_new', secret: signingKey } : {},
		});
		expect(await methods.create.call(hooks(context))).toBe(true);
		expect(requests.map((request) => request.method)).toEqual(['DELETE', 'POST']);
		expect(staticData.webhookId).toBe('whk_new');
	});

	it('surfaces the API message when the URL is refused', async () => {
		const { context } = createContext({
			params: { events: ['post.failed'] },
			respond: () => {
				throw apiFailure(400, {
					type: 'invalid_request',
					code: 'validation_failed',
					message: 'url: url must be a public https address',
					requestId: 'req_3',
				});
			},
		});
		const failure = await methods.create.call(hooks(context)).catch((e) => e);
		expect(failure).toBeInstanceOf(NodeApiError);
		expect(failure.message).toContain('public https address');
	});

	it('confirms a matching subscription', async () => {
		const { context, requests } = createContext({
			params: { events: ['post.partial', 'post.failed'] },
			staticData: { webhookId: 'whk_1', webhookSecret: signingKey },
			respond: () => ({
				id: 'whk_1',
				url: hookUrl,
				enabled: true,
				events: ['post.failed', 'post.partial'],
			}),
		});
		expect(await methods.checkExists.call(hooks(context))).toBe(true);
		expect(`${requests[0].method} ${requests[0].url}`).toBe(`GET ${BASE}/webhooks/whk_1`);
	});

	it('drops a subscription that is disabled, points elsewhere or has other events', async () => {
		for (const remote of [
			{ id: 'whk_1', url: hookUrl, enabled: false, events: ['post.failed'] },
			{
				id: 'whk_1',
				url: 'https://other.example.test/hook',
				enabled: true,
				events: ['post.failed'],
			},
			{ id: 'whk_1', url: hookUrl, enabled: true, events: ['post.published'] },
		]) {
			const { context, requests, staticData } = createContext({
				params: { events: ['post.failed'] },
				staticData: { webhookId: 'whk_1', webhookSecret: signingKey },
				respond: (request) => (request.method === 'GET' ? remote : {}),
			});
			expect(await methods.checkExists.call(hooks(context))).toBe(false);
			expect(requests.map((request) => request.method)).toEqual(['GET', 'DELETE']);
			expect(staticData).toEqual({});
		}
	});

	it('forgets a subscription the API no longer has and reports nothing to check without an ID', async () => {
		const gone = createContext({
			params: { events: ['post.failed'] },
			staticData: { webhookId: 'whk_1', webhookSecret: signingKey },
			respond: () => {
				throw apiFailure(404, {
					type: 'not_found',
					code: 'webhook_not_found',
					message: 'Webhook not found',
				});
			},
		});
		expect(await methods.checkExists.call(hooks(gone.context))).toBe(false);
		expect(gone.staticData).toEqual({});
		const empty = createContext({ params: { events: ['post.failed'] } });
		expect(await methods.checkExists.call(hooks(empty.context))).toBe(false);
		expect(empty.requests).toHaveLength(0);
	});

	it('deletes the subscription and clears the secret', async () => {
		const { context, requests, staticData } = createContext({
			staticData: { webhookId: 'whk_1', webhookSecret: signingKey, webhookUrl: hookUrl, other: 1 },
		});
		expect(await methods.delete.call(hooks(context))).toBe(true);
		expect(`${requests[0].method} ${requests[0].url}`).toBe(`DELETE ${BASE}/webhooks/whk_1`);
		expect(staticData).toEqual({ other: 1 });
	});

	it('treats an already removed subscription as deleted and keeps state when the API is down', async () => {
		const gone = createContext({
			staticData: { webhookId: 'whk_1', webhookSecret: signingKey },
			respond: () => {
				throw apiFailure(404, {
					type: 'not_found',
					code: 'webhook_not_found',
					message: 'Webhook not found',
				});
			},
		});
		expect(await methods.delete.call(hooks(gone.context))).toBe(true);
		expect(gone.staticData).toEqual({});
		const down = createContext({
			staticData: { webhookId: 'whk_1', webhookSecret: signingKey },
			respond: () => {
				throw apiFailure(500, {
					type: 'server',
					code: 'internal_error',
					message: 'Internal server error',
				});
			},
		});
		expect(await methods.delete.call(hooks(down.context))).toBe(false);
		expect(down.staticData.webhookId).toBe('whk_1');
	});
});

describe('webhook delivery', () => {
	const event = {
		id: 'evt_1',
		object: 'event',
		type: 'post.failed',
		data: { post: { id: 'pst_1' } },
	};
	const deliver = async (input: {
		body?: string;
		signedBody?: string;
		ageSeconds?: number;
		header?: string | null;
		options?: IDataObject;
		state?: IDataObject;
	}) => {
		const body = input.body ?? JSON.stringify(event);
		const ts = Math.floor(Date.now() / 1000) - (input.ageSeconds ?? 0);
		const signature = `t=${ts},v1=${createHmac('sha256', signingKey)
			.update(`${ts}.${input.signedBody ?? body}`)
			.digest('hex')}`;
		const header = input.header === undefined ? signature : input.header;
		const response = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
		const context = {
			getRequestObject: () => ({ rawBody: Buffer.from(body) }),
			getResponseObject: () => response,
			getWorkflowStaticData: () => input.state ?? { webhookId: 'whk_1', webhookSecret: signingKey },
			getNodeParameter: (_name: string, fallback: unknown) => input.options ?? fallback,
			getHeaderData: () => (header ? { 'trendguru-signature': header } : {}),
			getNode: () => node,
			helpers: { returnJsonArray: (data: IDataObject) => [{ json: data }] },
		} as unknown as IWebhookFunctions;
		const result = await new TrendGuruTrigger().webhook.call(context);
		return { result, response };
	};

	it('starts the workflow with the event of a correctly signed delivery', async () => {
		const { result, response } = await deliver({});
		expect(result.workflowData).toEqual([[{ json: event }]]);
		expect(response.status).not.toHaveBeenCalled();
	});

	it('answers 401 and starts nothing for a tampered body', async () => {
		const { result, response } = await deliver({
			body: JSON.stringify({ ...event, type: 'post.published' }),
			signedBody: JSON.stringify(event),
		});
		expect(result).toEqual({ noWebhookResponse: true });
		expect(response.status).toHaveBeenCalledWith(401);
		expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ reason: 'mismatch' }));
	});

	it('answers 401 for a stale timestamp unless the tolerance allows it', async () => {
		const stale = await deliver({ ageSeconds: 301 });
		expect(stale.response.status).toHaveBeenCalledWith(401);
		expect(stale.response.json).toHaveBeenCalledWith(
			expect.objectContaining({ reason: 'stale_timestamp' }),
		);
		const allowed = await deliver({ ageSeconds: 301, options: { toleranceSeconds: 600 } });
		expect(allowed.result.workflowData).toBeDefined();
	});

	it('answers 401 without a signature header or without a stored secret', async () => {
		const unsigned = await deliver({ header: null });
		expect(unsigned.response.status).toHaveBeenCalledWith(401);
		const noSecret = await deliver({ state: {} });
		expect(noSecret.response.status).toHaveBeenCalledWith(401);
		expect(JSON.stringify(noSecret.response.json.mock.calls)).not.toContain(signingKey);
	});

	it('acknowledges test pings without starting the workflow unless asked to', async () => {
		const body = JSON.stringify({ id: 'evt_2', object: 'event', type: 'ping', data: {} });
		const ignored = await deliver({ body });
		expect(ignored.result).toEqual({ noWebhookResponse: true });
		expect(ignored.response.status).toHaveBeenCalledWith(200);
		const included = await deliver({ body, options: { includePings: true } });
		expect(included.result.workflowData).toBeDefined();
	});
});

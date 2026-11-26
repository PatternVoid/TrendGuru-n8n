import type { IDataObject, IExecuteFunctions, IHookFunctions, INode } from 'n8n-workflow';
import { vi } from 'vitest';

export const BASE = 'https://api.example.test/api/v1';

export const node: INode = {
	id: 'node-1',
	name: 'TrendGuru',
	type: 'n8n-nodes-trendguru.trendGuru',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

export interface RecordedRequest {
	method?: string;
	url: string;
	qs?: IDataObject;
	body?: unknown;
	headers?: IDataObject;
}

export type Responder = (request: RecordedRequest) => unknown;

export function apiFailure(status: number, error: IDataObject) {
	const failure = new Error(`Request failed with status code ${status}`) as Error & {
		response: { status: number; data: unknown };
	};
	failure.response = { status, data: { error: { status, ...error } } };
	return failure;
}

export function createContext(options: {
	params?: IDataObject | IDataObject[];
	items?: number;
	respond?: Responder;
	respondPlain?: Responder;
	continueOnFail?: boolean;
	binary?: IDataObject;
	buffer?: Buffer;
	staticData?: IDataObject;
	webhookUrl?: string;
}) {
	const requests: RecordedRequest[] = [];
	const plainRequests: RecordedRequest[] = [];
	const staticData = options.staticData ?? {};
	const paramsFor = (index: number) =>
		Array.isArray(options.params) ? (options.params[index] ?? {}) : (options.params ?? {});
	const read = (name: string, a?: unknown, b?: unknown) => {
		const index = typeof a === 'number' ? a : 0;
		const fallback = typeof a === 'number' ? b : a;
		const params = paramsFor(index);
		return name in params ? params[name] : fallback;
	};
	const context = {
		getInputData: () => Array.from({ length: options.items ?? 1 }, () => ({ json: {} })),
		getNodeParameter: vi.fn(read),
		getNode: () => node,
		continueOnFail: () => options.continueOnFail ?? false,
		getCredentials: vi.fn(async () => ({ apiKey: 'tg_test_dummy', baseUrl: `${BASE}/` })),
		getWorkflowStaticData: () => staticData,
		getWorkflow: () => ({ id: 'wf-1', name: 'Alerts', active: true }),
		getNodeWebhookUrl: () => options.webhookUrl ?? 'https://n8n.example.test/webhook/abc/webhook',
		helpers: {
			httpRequestWithAuthentication: vi.fn(
				async (_credential: string, request: RecordedRequest) => {
					requests.push(request);
					return options.respond ? options.respond(request) : {};
				},
			),
			httpRequest: vi.fn(async (request: RecordedRequest) => {
				plainRequests.push(request);
				return options.respondPlain ? options.respondPlain(request) : {};
			}),
			assertBinaryData: vi.fn(() => options.binary ?? {}),
			getBinaryDataBuffer: vi.fn(async () => options.buffer ?? Buffer.alloc(0)),
			getBinaryMetadata: vi.fn(async () => ({ fileSize: 1234 })),
			getBinaryStream: vi.fn(async () => 'stream-handle'),
			returnJsonArray: (data: IDataObject | IDataObject[]) =>
				(Array.isArray(data) ? data : [data]).map((json) => ({ json })),
		},
	};
	return {
		context: context as unknown as IExecuteFunctions & IHookFunctions,
		requests,
		plainRequests,
		staticData,
	};
}

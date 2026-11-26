import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INode,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'trendGuruApi';
export const DEFAULT_BASE_URL = 'https://trend.guru/api/v1';
export const PAGE_SIZE = 100;

export type TrendGuruContext =
	| IExecuteFunctions
	| ILoadOptionsFunctions
	| IHookFunctions
	| IWebhookFunctions;

export interface TrendGuruErrorInfo {
	type: string | null;
	code: string | null;
	message: string;
	status: number | null;
	requestId: string | null;
	details: unknown;
}

export interface TrendGuruList {
	object?: string;
	data?: IDataObject[];
	hasMore?: boolean;
	nextCursor?: string | null;
}

const HINTS: Record<string, string> = {
	unauthenticated: 'Check the API key in the TrendGuru credentials.',
	insufficient_scope: 'Create an API key that includes the scope this operation needs.',
	read_only_key: 'This API key is read-only. Use a key with write scopes.',
	session_required: 'This endpoint works only in the TrendGuru dashboard, not with an API key.',
	insufficient_credits: 'Add credits or change the plan in the TrendGuru dashboard.',
	plan_required: 'This feature needs a paid TrendGuru plan.',
	account_reconnect_required: 'Reconnect the account in the TrendGuru dashboard.',
	rate_limited: 'Slow the workflow down or turn on Retry On Fail for this node.',
	invalid_targets: "Run the 'Validate' operation to see which network rule the post breaks.",
	duplicate_content: 'The same content went to this account within the last 24 hours.',
	file_too_large: 'The file is over the size limit of the current plan.',
};

function asObject(value: unknown): IDataObject | null {
	if (!value) return null;
	if (Buffer.isBuffer(value)) return asObject(value.toString('utf8'));
	if (typeof value === 'string') {
		try {
			return asObject(JSON.parse(value));
		} catch {
			return null;
		}
	}
	return typeof value === 'object' && !Array.isArray(value) ? (value as IDataObject) : null;
}

function findErrorBody(error: unknown): IDataObject | null {
	const root = error as IDataObject | null;
	if (!root || typeof root !== 'object') return null;
	const response = root.response as IDataObject | undefined;
	const cause = root.cause as IDataObject | undefined;
	const causeResponse = cause?.response as IDataObject | undefined;
	const context = root.context as IDataObject | undefined;
	const candidates: unknown[] = [
		response?.data,
		response?.body,
		causeResponse?.data,
		causeResponse?.body,
		context?.data,
		root.error,
		cause?.error,
		root.body,
		root.description,
	];
	for (const candidate of candidates) {
		const body = asObject(candidate);
		if (!body) continue;
		const inner = asObject(body.error);
		if (inner && (typeof inner.code === 'string' || typeof inner.message === 'string'))
			return inner;
		if (typeof body.code === 'string' && typeof body.message === 'string' && 'type' in body) {
			return body;
		}
	}
	return null;
}

function findStatus(error: unknown): number | null {
	const root = error as IDataObject | null;
	if (!root || typeof root !== 'object') return null;
	const response = root.response as IDataObject | undefined;
	const cause = root.cause as IDataObject | undefined;
	const causeResponse = cause?.response as IDataObject | undefined;
	for (const value of [response?.status, causeResponse?.status, root.httpCode, root.statusCode]) {
		const status = Number(value);
		if (Number.isInteger(status) && status >= 100) return status;
	}
	return null;
}

export function parseTrendGuruError(error: unknown): TrendGuruErrorInfo {
	const body = findErrorBody(error);
	const fallback = (error as { message?: unknown } | null)?.message;
	const status = findStatus(error);
	if (!body) {
		return {
			type: null,
			code: null,
			message:
				typeof fallback === 'string' && fallback
					? fallback
					: 'The TrendGuru request did not succeed',
			status,
			requestId: null,
			details: undefined,
		};
	}
	const bodyStatus = Number(body.status);
	return {
		type: typeof body.type === 'string' ? body.type : null,
		code: typeof body.code === 'string' ? body.code : null,
		message:
			typeof body.message === 'string' && body.message ? body.message : String(fallback ?? ''),
		status: status ?? (Number.isInteger(bodyStatus) ? bodyStatus : null),
		requestId: typeof body.requestId === 'string' ? body.requestId : null,
		details: body.details,
	};
}

export function describeTrendGuruError(info: TrendGuruErrorInfo): string {
	const parts: string[] = [];
	if (info.code) parts.push(`Code: ${info.code}`);
	if (info.type) parts.push(`Type: ${info.type}`);
	if (info.status) parts.push(`HTTP ${info.status}`);
	if (info.requestId) parts.push(`Request ID: ${info.requestId}`);
	let text = parts.join(' | ');
	const hint = info.code ? HINTS[info.code] : undefined;
	if (hint) text = text ? `${text}. ${hint}` : hint;
	if (info.details !== undefined && info.details !== null) {
		const details = JSON.stringify(info.details);
		text = `${text}${text ? ' ' : ''}Details: ${details.length > 1500 ? `${details.slice(0, 1500)}...` : details}`;
	}
	return text;
}

export function toNodeApiError(node: INode, error: unknown, itemIndex?: number): NodeApiError {
	const info = parseTrendGuruError(error);
	const description = describeTrendGuruError(info);
	const apiError = new NodeApiError(node, (error ?? {}) as JsonObject, {
		message: info.message,
		description,
		httpCode: info.status ? String(info.status) : undefined,
		itemIndex,
	});
	apiError.message = info.message;
	apiError.description = description || null;
	apiError.context = { ...apiError.context, trendGuru: info as unknown as IDataObject };
	return apiError;
}

export function asNodeError(
	node: INode,
	error: unknown,
	itemIndex?: number,
): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	return new NodeOperationError(node, error as Error, { itemIndex });
}

export function errorOutput(error: unknown): IDataObject {
	const context = (error as { context?: IDataObject } | null)?.context;
	const info =
		(context?.trendGuru as unknown as TrendGuruErrorInfo | undefined) ?? parseTrendGuruError(error);
	const out: IDataObject = { error: info.message };
	if (info.code) out.code = info.code;
	if (info.type) out.type = info.type;
	if (info.status) out.status = info.status;
	if (info.requestId) out.requestId = info.requestId;
	if (info.details !== undefined && info.details !== null)
		out.details = info.details as IDataObject;
	return out;
}

export async function getBaseUrl(this: TrendGuruContext): Promise<string> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const raw = typeof credentials.baseUrl === 'string' ? credentials.baseUrl.trim() : '';
	return (raw || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function cleanQuery(qs: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [key, value] of Object.entries(qs)) {
		if (value === undefined || value === null || value === '') continue;
		if (Array.isArray(value)) {
			if (value.length) out[key] = value.join(',');
			continue;
		}
		out[key] = value;
	}
	return out;
}

export async function trendGuruApiRequest(
	this: TrendGuruContext,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs: IDataObject = {},
	headers: IDataObject = {},
	itemIndex?: number,
): Promise<IDataObject> {
	const baseUrl = await getBaseUrl.call(this);
	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}${path}`,
		headers: { Accept: 'application/json', ...headers },
		json: true,
	};
	const query = cleanQuery(qs);
	if (Object.keys(query).length) options.qs = query;
	if (body !== undefined) options.body = body;
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_NAME,
			options,
		)) as IDataObject;
	} catch (error) {
		throw toNodeApiError(this.getNode(), error, itemIndex);
	}
}

export async function trendGuruApiRequestAllItems(
	this: TrendGuruContext,
	path: string,
	qs: IDataObject = {},
	limit?: number,
	itemIndex?: number,
): Promise<IDataObject[]> {
	const items: IDataObject[] = [];
	let cursor: string | undefined;
	for (;;) {
		const remaining = limit === undefined ? PAGE_SIZE : limit - items.length;
		if (remaining <= 0) break;
		const page = (await trendGuruApiRequest.call(
			this,
			'GET',
			path,
			undefined,
			{ ...qs, limit: Math.min(PAGE_SIZE, remaining), cursor },
			{},
			itemIndex,
		)) as TrendGuruList;
		const data = Array.isArray(page.data) ? page.data : [];
		items.push(...data);
		if (!page.hasMore || !page.nextCursor || !data.length) break;
		cursor = page.nextCursor;
	}
	return limit === undefined ? items : items.slice(0, limit);
}

import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import type { AccountRef, MediaEntry, PublishMode } from './post';
import {
	buildPostBody,
	optionKeysNeedingAccounts,
	parseJsonObject,
	simplifyAccount,
	simplifyPost,
	toIsoDate,
} from './post';
import {
	asNodeError,
	toNodeApiError,
	trendGuruApiRequest,
	trendGuruApiRequestAllItems,
} from './transport';

export interface AccountCache {
	accounts?: AccountRef[];
}

function requireId(this: IExecuteFunctions, name: string, label: string, i: number): string {
	const value = String(this.getNodeParameter(name, i, '') ?? '').trim();
	if (!value) {
		throw new NodeOperationError(this.getNode(), `'${label}' is empty`, {
			itemIndex: i,
			description: `Set '${label}' to the ID of an existing record.`,
		});
	}
	return encodeURIComponent(value);
}

async function composePost(
	this: IExecuteFunctions,
	i: number,
	cache: AccountCache,
): Promise<{ body: IDataObject; idempotencyKey: string }> {
	const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const rawAccountIds = this.getNodeParameter('accountIds', i, []) as string[] | string;
	const accountIds = (
		Array.isArray(rawAccountIds) ? rawAccountIds : String(rawAccountIds).split(',')
	)
		.map((id) => String(id).trim())
		.filter(Boolean);
	const media = this.getNodeParameter('media', i, {}) as { items?: MediaEntry[] };
	const publishMode = this.getNodeParameter('publishMode', i, 'now') as PublishMode;
	try {
		const platformOptions = parseJsonObject(additional.platformOptions, 'Platform Options');
		if (optionKeysNeedingAccounts(platformOptions, accountIds) && !cache.accounts) {
			const response = await trendGuruApiRequest.call(
				this,
				'GET',
				'/accounts',
				undefined,
				{},
				{},
				i,
			);
			const rows = Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
			cache.accounts = rows.map((row) => ({ id: String(row.id), platform: String(row.platform) }));
		}
		const body = buildPostBody({
			publishMode,
			publishAt:
				publishMode === 'schedule' ? String(this.getNodeParameter('publishAt', i, '')) : '',
			text: this.getNodeParameter('text', i, '') as string,
			accountIds,
			media: media.items,
			title: additional.title as string | undefined,
			timezone: additional.timezone as string | undefined,
			tags: additional.tags as string | undefined,
			metadata: additional.metadata,
			platformOptions,
			dryRun: additional.dryRun as boolean | undefined,
			wait: additional.wait as boolean | undefined,
			accounts: cache.accounts,
		});
		return { body, idempotencyKey: String(additional.idempotencyKey ?? '').trim() };
	} catch (error) {
		throw asNodeError(this.getNode(), error, i);
	}
}

async function postOperation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
	cache: AccountCache,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'create') {
		const { body, idempotencyKey } = await composePost.call(this, i, cache);
		const headers: IDataObject = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {};
		return await trendGuruApiRequest.call(this, 'POST', '/posts', body, {}, headers, i);
	}
	if (operation === 'validate') {
		const { body } = await composePost.call(this, i, cache);
		return await trendGuruApiRequest.call(this, 'POST', '/posts/validate', body, {}, {}, i);
	}
	if (operation === 'get') {
		const id = requireId.call(this, 'postId', 'Post ID', i);
		const post = await trendGuruApiRequest.call(this, 'GET', `/posts/${id}`, undefined, {}, {}, i);
		return this.getNodeParameter('simplify', i, true) ? simplifyPost(post) : post;
	}
	if (operation === 'getAll') {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const qs: IDataObject = { ...filters };
		try {
			if (filters.from) qs.from = toIsoDate(String(filters.from), 'From');
			if (filters.to) qs.to = toIsoDate(String(filters.to), 'To');
		} catch (error) {
			throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
		}
		const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
		const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
		const posts = await trendGuruApiRequestAllItems.call(this, '/posts', qs, limit, i);
		return this.getNodeParameter('simplify', i, true) ? posts.map(simplifyPost) : posts;
	}
	if (operation === 'retry') {
		const id = requireId.call(this, 'postId', 'Post ID', i);
		return await trendGuruApiRequest.call(this, 'POST', `/posts/${id}/retry`, {}, {}, {}, i);
	}
	if (operation === 'delete') {
		const id = requireId.call(this, 'postId', 'Post ID', i);
		const fromPlatforms = this.getNodeParameter('fromPlatforms', i, false) as boolean;
		const path = fromPlatforms ? `/posts/${id}/platform-copies` : `/posts/${id}`;
		return await trendGuruApiRequest.call(this, 'DELETE', path, undefined, {}, {}, i);
	}
	throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

async function accountOperation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	if (operation === 'get') {
		const id = requireId.call(this, 'accountId', 'Account', i);
		const account = await trendGuruApiRequest.call(
			this,
			'GET',
			`/accounts/${id}`,
			undefined,
			{},
			{},
			i,
		);
		return simplify ? simplifyAccount(account) : account;
	}
	if (operation === 'getAll') {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const response = await trendGuruApiRequest.call(
			this,
			'GET',
			'/accounts',
			undefined,
			filters,
			{},
			i,
		);
		let accounts = Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
		if (!this.getNodeParameter('returnAll', i, false)) {
			accounts = accounts.slice(0, this.getNodeParameter('limit', i, 50) as number);
		}
		return simplify ? accounts.map(simplifyAccount) : accounts;
	}
	throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

async function profileOperation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject[]> {
	if (operation !== 'getAll') {
		throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, {
			itemIndex: i,
		});
	}
	const qs: IDataObject = this.getNodeParameter('includeAccounts', i, false)
		? { expand: 'accounts' }
		: {};
	const response = await trendGuruApiRequest.call(this, 'GET', '/profiles', undefined, qs, {}, i);
	const profiles = Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
	if (this.getNodeParameter('returnAll', i, false)) return profiles;
	return profiles.slice(0, this.getNodeParameter('limit', i, 50) as number);
}

async function discardMedia(this: IExecuteFunctions, mediaId: string): Promise<boolean> {
	try {
		await trendGuruApiRequest.call(this, 'DELETE', `/media/${encodeURIComponent(mediaId)}`);
		return true;
	} catch {
		return false;
	}
}

async function uploadMedia(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const property = this.getNodeParameter('binaryPropertyName', i, 'data') as string;
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const binary = this.helpers.assertBinaryData(i, property);
	const filename =
		String(options.filename ?? '').trim() ||
		binary.fileName ||
		`upload${binary.fileExtension ? `.${binary.fileExtension}` : ''}`;
	const contentType = (binary.mimeType || 'application/octet-stream').split(';')[0].trim();
	let content: unknown;
	let size: number;
	if (binary.id) {
		size = (await this.helpers.getBinaryMetadata(binary.id)).fileSize;
		content = await this.helpers.getBinaryStream(binary.id);
	} else {
		const buffer = await this.helpers.getBinaryDataBuffer(i, property);
		size = buffer.length;
		content = buffer;
	}
	const created = await trendGuruApiRequest.call(
		this,
		'POST',
		'/media',
		{ filename, contentType, size },
		{},
		{},
		i,
	);
	const upload = created.upload as { url?: string; headers?: IDataObject } | undefined;
	if (!upload?.url) {
		throw new NodeOperationError(this.getNode(), 'TrendGuru returned no upload address', {
			itemIndex: i,
		});
	}
	try {
		const uploaded = await this.helpers.httpRequest({
			method: 'PUT',
			url: upload.url,
			headers: { Accept: 'application/json', ...upload.headers, 'Content-Length': size },
			body: content as Buffer,
		});
		if (typeof uploaded === 'string') return JSON.parse(uploaded) as IDataObject;
		return uploaded as IDataObject;
	} catch (error) {
		const failure = toNodeApiError(this.getNode(), error, i);
		if (typeof created.id === 'string') await discardMedia.call(this, created.id);
		throw failure;
	}
}

async function mediaOperation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'upload') return await uploadMedia.call(this, i);
	if (operation === 'get') {
		const id = requireId.call(this, 'mediaId', 'Media ID', i);
		return await trendGuruApiRequest.call(this, 'GET', `/media/${id}`, undefined, {}, {}, i);
	}
	if (operation === 'delete') {
		const id = requireId.call(this, 'mediaId', 'Media ID', i);
		return await trendGuruApiRequest.call(this, 'DELETE', `/media/${id}`, undefined, {}, {}, i);
	}
	if (operation === 'getAll') {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
		const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
		return await trendGuruApiRequestAllItems.call(this, '/media', filters, limit, i);
	}
	throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

async function analyticsOperation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	const days = this.getNodeParameter('days', i, 30) as number;
	if (operation === 'getAccounts') {
		const accountIds = this.getNodeParameter('accountIds', i, []) as string[];
		const report = await trendGuruApiRequest.call(
			this,
			'GET',
			'/analytics/accounts',
			undefined,
			{ days, accountIds },
			{},
			i,
		);
		const output = this.getNodeParameter('output', i, 'accounts') as string;
		if (output === 'raw') return report;
		if (output === 'totals') {
			return { days: report.days, ...((report.totals as IDataObject | undefined) ?? {}) };
		}
		const rows = Array.isArray(report.accounts) ? (report.accounts as IDataObject[]) : [];
		return rows.map((row) => ({ days: report.days, ...row }));
	}
	if (operation === 'getTopPosts') {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const response = await trendGuruApiRequest.call(
			this,
			'GET',
			'/analytics/content',
			undefined,
			{
				days,
				sort: this.getNodeParameter('sort', i, 'likes') as string,
				limit: this.getNodeParameter('limit', i, 50) as number,
				...filters,
			},
			{},
			i,
		);
		return Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
	}
	throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

export async function runOperation(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
	cache: AccountCache,
): Promise<IDataObject | IDataObject[]> {
	if (resource === 'post') return await postOperation.call(this, operation, i, cache);
	if (resource === 'account') return await accountOperation.call(this, operation, i);
	if (resource === 'profile') return await profileOperation.call(this, operation, i);
	if (resource === 'media') return await mediaOperation.call(this, operation, i);
	if (resource === 'analytics') return await analyticsOperation.call(this, operation, i);
	if (resource === 'usage') {
		return await trendGuruApiRequest.call(this, 'GET', '/billing/usage', undefined, {}, {}, i);
	}
	throw new NodeOperationError(this.getNode(), `The resource "${resource}" is not supported`, {
		itemIndex: i,
	});
}

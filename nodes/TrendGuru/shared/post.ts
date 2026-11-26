import type { IDataObject } from 'n8n-workflow';

export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'twitter', 'linkedin'];

export type PublishMode = 'now' | 'schedule' | 'draft';

export interface MediaEntry {
	source?: string;
	url?: string;
	mediaId?: string;
	type?: string;
}

export interface AccountRef {
	id: string;
	platform: string;
}

export interface PostInput {
	publishMode: PublishMode;
	publishAt?: string;
	text?: string;
	accountIds: string[];
	media?: MediaEntry[];
	title?: string;
	timezone?: string;
	tags?: string;
	metadata?: unknown;
	platformOptions?: unknown;
	dryRun?: boolean;
	wait?: boolean;
	accounts?: AccountRef[];
}

function safeJsonParse(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

export function parseJsonObject(value: unknown, label: string): IDataObject | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	let parsed: unknown = value;
	if (typeof value === 'string') {
		if (!value.trim()) return undefined;
		parsed = safeJsonParse(value);
		if (parsed === undefined) throw new Error(`'${label}' must be valid JSON`);
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(`'${label}' must be a JSON object`);
	}
	return Object.keys(parsed).length ? (parsed as IDataObject) : undefined;
}

export function toIsoDate(value: string, label: string): string {
	const date = new Date(value);
	if (!value || Number.isNaN(date.getTime())) {
		throw new Error(`'${label}' must be a date and time, for example 2026-01-31T09:00:00Z`);
	}
	return date.toISOString();
}

export function splitList(value: unknown): string[] {
	if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
	if (typeof value !== 'string') return [];
	return value
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean);
}

export function buildMedia(entries: MediaEntry[] | undefined): IDataObject[] {
	const media: IDataObject[] = [];
	for (const entry of entries ?? []) {
		if (entry.source === 'id') {
			const id = (entry.mediaId ?? '').trim();
			if (id) media.push({ id });
			continue;
		}
		const url = (entry.url ?? '').trim();
		if (!url) continue;
		const item: IDataObject = { url };
		if (entry.type && entry.type !== 'auto') item.type = entry.type;
		media.push(item);
	}
	return media;
}

export function optionKeysNeedingAccounts(
	platformOptions: IDataObject | undefined,
	accountIds: string[],
): boolean {
	if (!platformOptions) return false;
	return Object.keys(platformOptions).some((key) => !accountIds.includes(key));
}

export function resolveTargetOptions(
	platformOptions: IDataObject | undefined,
	accountIds: string[],
	accounts: AccountRef[] = [],
): Record<string, IDataObject> {
	const result: Record<string, IDataObject> = {};
	if (!platformOptions) return result;
	for (const [key, value] of Object.entries(platformOptions)) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) {
			throw new Error(`'Platform Options' value for "${key}" must be a JSON object`);
		}
		if (!accountIds.includes(key) && !PLATFORMS.includes(key)) {
			throw new Error(
				`'Platform Options' key "${key}" is neither a network name (${PLATFORMS.join(', ')}) nor one of the selected account IDs`,
			);
		}
	}
	for (const accountId of accountIds) {
		const platform = accounts.find((account) => account.id === accountId)?.platform;
		const byPlatform = platform
			? (platformOptions[platform] as IDataObject | undefined)
			: undefined;
		const byAccount = platformOptions[accountId] as IDataObject | undefined;
		if (byPlatform || byAccount) result[accountId] = { ...byPlatform, ...byAccount };
	}
	return result;
}

export function buildPostBody(input: PostInput): IDataObject {
	const body: IDataObject = {};
	if (input.text) body.text = input.text;
	if (input.title) body.title = input.title;
	const media = buildMedia(input.media);
	if (media.length) body.media = media;
	const accountIds = [...new Set(input.accountIds.map((id) => id.trim()).filter(Boolean))];
	const options = resolveTargetOptions(
		parseJsonObject(input.platformOptions, 'Platform Options'),
		accountIds,
		input.accounts,
	);
	if (accountIds.length) {
		body.targets = accountIds.map((accountId) => {
			const target: IDataObject = { accountId };
			if (options[accountId]) target.options = options[accountId];
			return target;
		});
	}
	if (input.publishMode === 'now') body.publishAt = 'now';
	if (input.publishMode === 'schedule')
		body.publishAt = toIsoDate(input.publishAt ?? '', 'Publish At');
	if (input.publishMode === 'draft') body.draft = true;
	if (input.timezone) body.timezone = input.timezone;
	const tags = splitList(input.tags);
	if (tags.length) body.tags = tags;
	const metadata = parseJsonObject(input.metadata, 'Metadata');
	if (metadata) body.metadata = metadata;
	if (input.dryRun) body.dryRun = true;
	if (input.wait === false && input.publishMode === 'now') body.wait = false;
	return body;
}

export function simplifyPost(post: IDataObject): IDataObject {
	const targets = Array.isArray(post.targets) ? (post.targets as IDataObject[]) : [];
	return {
		id: post.id,
		status: post.status,
		text: post.text,
		title: post.title,
		publishAt: post.publishAt,
		publishedAt: post.publishedAt,
		createdAt: post.createdAt,
		platforms: [...new Set(targets.map((target) => target.platform as string))],
		urls: targets.map((target) => target.url).filter(Boolean) as string[],
		targets: targets.map((target) => ({
			id: target.id,
			accountId: target.accountId,
			platform: target.platform,
			status: target.status,
			url: target.url ?? null,
			error: (target.error as IDataObject | null)?.message ?? null,
		})),
	};
}

export function simplifyAccount(account: IDataObject): IDataObject {
	return {
		id: account.id,
		platform: account.platform,
		username: account.username,
		displayName: account.displayName,
		status: account.status,
		profileId: account.profileId,
		profileUrl: account.profileUrl,
		followers: account.followers,
		lastError: account.lastError,
		connectedAt: account.connectedAt,
	};
}

import type { IDataObject, ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';
import { trendGuruApiRequest } from './transport';

const PLATFORM_NAMES: Record<string, string> = {
	facebook: 'Facebook',
	instagram: 'Instagram',
	linkedin: 'LinkedIn',
	tiktok: 'TikTok',
	twitter: 'X',
	youtube: 'YouTube',
};

export function accountLabel(account: IDataObject): string {
	const platform = String(account.platform ?? '');
	const name = String(account.displayName || account.username || account.id);
	const handle = account.username && account.username !== name ? ` @${account.username}` : '';
	const state = account.status && account.status !== 'connected' ? ', needs reconnecting' : '';
	return `${name}${handle} (${PLATFORM_NAMES[platform] ?? platform}${state})`;
}

export async function getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const response = await trendGuruApiRequest.call(this, 'GET', '/accounts');
	const accounts = Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
	return accounts
		.map((account) => ({ name: accountLabel(account), value: String(account.id) }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getProfiles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const response = await trendGuruApiRequest.call(this, 'GET', '/profiles');
	const profiles = Array.isArray(response.data) ? (response.data as IDataObject[]) : [];
	return profiles
		.map((profile) => ({ name: String(profile.name ?? profile.id), value: String(profile.id) }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

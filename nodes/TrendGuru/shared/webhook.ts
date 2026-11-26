import type { IDataObject, IHookFunctions } from 'n8n-workflow';
import { asNodeError, parseTrendGuruError, trendGuruApiRequest } from './transport';

export const WEBHOOK_EVENTS = [
	'post.scheduled',
	'post.published',
	'post.partial',
	'post.failed',
	'post.canceled',
	'target.published',
	'target.failed',
	'account.connected',
	'account.disconnected',
	'analytics.synced',
	'trend.detected',
];

export interface TriggerState extends IDataObject {
	webhookId?: string;
	webhookSecret?: string;
	webhookUrl?: string;
	webhookEvents?: string[];
}

export function normalizeEvents(selected: string[]): string[] {
	const events = [...new Set(selected.filter(Boolean))];
	if (events.includes('*')) return ['*'];
	return events.sort();
}

export function sameEvents(a: string[] | undefined, b: string[]): boolean {
	const left = normalizeEvents(a ?? []);
	const right = normalizeEvents(b);
	return left.length === right.length && left.every((event, index) => event === right[index]);
}

export function subscriptionName(workflowName: string | undefined, workflowId: string | undefined) {
	const label = (workflowName || workflowId || 'workflow').trim();
	return `n8n: ${label}`.slice(0, 64);
}

function isNotFound(error: unknown): boolean {
	const context = (error as { context?: IDataObject } | null)?.context;
	const info = (context?.trendGuru as IDataObject | undefined) ?? parseTrendGuruError(error);
	return info.status === 404 || info.code === 'webhook_not_found';
}

export function clearState(state: TriggerState) {
	delete state.webhookId;
	delete state.webhookSecret;
	delete state.webhookUrl;
	delete state.webhookEvents;
}

async function removeSubscription(this: IHookFunctions, webhookId: string): Promise<boolean> {
	try {
		await trendGuruApiRequest.call(this, 'DELETE', `/webhooks/${encodeURIComponent(webhookId)}`);
		return true;
	} catch (error) {
		if (isNotFound(error)) return true;
		return false;
	}
}

export async function subscriptionExists(
	this: IHookFunctions,
	state: TriggerState,
	url: string,
	events: string[],
): Promise<boolean> {
	if (!state.webhookId) return false;
	let remote: IDataObject;
	try {
		remote = await trendGuruApiRequest.call(
			this,
			'GET',
			`/webhooks/${encodeURIComponent(state.webhookId)}`,
		);
	} catch (error) {
		if (isNotFound(error)) {
			clearState(state);
			return false;
		}
		throw asNodeError(this.getNode(), error);
	}
	const usable =
		remote.url === url &&
		remote.enabled === true &&
		!!state.webhookSecret &&
		sameEvents(remote.events as string[] | undefined, events);
	if (usable) return true;
	if (await removeSubscription.call(this, state.webhookId)) clearState(state);
	return false;
}

export async function createSubscription(
	this: IHookFunctions,
	state: TriggerState,
	url: string,
	events: string[],
): Promise<boolean> {
	if (state.webhookId) {
		if (!(await removeSubscription.call(this, state.webhookId))) return false;
		clearState(state);
	}
	const workflow = this.getWorkflow();
	const created = await trendGuruApiRequest.call(this, 'POST', '/webhooks', {
		name: subscriptionName(workflow.name, workflow.id),
		url,
		events: normalizeEvents(events),
	});
	if (typeof created.id !== 'string' || typeof created.secret !== 'string' || !created.secret) {
		if (typeof created.id === 'string') await removeSubscription.call(this, created.id);
		return false;
	}
	state.webhookId = created.id;
	state.webhookSecret = created.secret;
	state.webhookUrl = url;
	state.webhookEvents = normalizeEvents(events);
	return true;
}

export async function deleteSubscription(
	this: IHookFunctions,
	state: TriggerState,
): Promise<boolean> {
	if (!state.webhookId) return true;
	if (!(await removeSubscription.call(this, state.webhookId))) return false;
	clearState(state);
	return true;
}

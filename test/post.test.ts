import { describe, expect, it } from 'vitest';
import {
	buildMedia,
	buildPostBody,
	optionKeysNeedingAccounts,
	parseJsonObject,
	simplifyPost,
} from '../nodes/TrendGuru/shared/post';

const accounts = [
	{ id: 'acc_ig', platform: 'instagram' },
	{ id: 'acc_yt', platform: 'youtube' },
	{ id: 'acc_yt2', platform: 'youtube' },
];

describe('buildPostBody', () => {
	it('builds a publish-now post with targets, media and per-network options', () => {
		const body = buildPostBody({
			publishMode: 'now',
			text: 'Hello',
			title: 'Launch',
			accountIds: ['acc_ig', 'acc_yt', 'acc_yt2', 'acc_ig'],
			media: [
				{ source: 'url', url: ' https://example.com/a.mp4 ', type: 'video' },
				{ source: 'url', url: 'https://example.com/b.jpg', type: 'auto' },
				{ source: 'id', mediaId: 'med_1' },
				{ source: 'url', url: '' },
			],
			platformOptions: JSON.stringify({
				youtube: { visibility: 'unlisted', title: 'From platform' },
				acc_yt2: { visibility: 'public' },
				tiktok: { privacy: 'public' },
			}),
			tags: 'launch, video ,',
			metadata: '{"campaign":"q1"}',
			timezone: 'Europe/Berlin',
			accounts,
		});
		expect(body).toEqual({
			text: 'Hello',
			title: 'Launch',
			media: [
				{ url: 'https://example.com/a.mp4', type: 'video' },
				{ url: 'https://example.com/b.jpg' },
				{ id: 'med_1' },
			],
			targets: [
				{ accountId: 'acc_ig' },
				{ accountId: 'acc_yt', options: { visibility: 'unlisted', title: 'From platform' } },
				{ accountId: 'acc_yt2', options: { visibility: 'public', title: 'From platform' } },
			],
			publishAt: 'now',
			timezone: 'Europe/Berlin',
			tags: ['launch', 'video'],
			metadata: { campaign: 'q1' },
		});
	});

	it('turns a schedule time into an ISO timestamp with an offset', () => {
		const body = buildPostBody({
			publishMode: 'schedule',
			publishAt: '2026-03-01T10:00:00+02:00',
			text: 'Later',
			accountIds: ['acc_ig'],
		});
		expect(body.publishAt).toBe('2026-03-01T08:00:00.000Z');
		expect(body.draft).toBeUndefined();
	});

	it('refuses a schedule without a usable time', () => {
		expect(() =>
			buildPostBody({ publishMode: 'schedule', publishAt: 'soon', accountIds: ['acc_ig'] }),
		).toThrow(/Publish At/);
	});

	it('saves a draft without targets or publishAt', () => {
		expect(buildPostBody({ publishMode: 'draft', text: 'Idea', accountIds: [] })).toEqual({
			text: 'Idea',
			draft: true,
		});
	});

	it('sends wait:false only when publishing now', () => {
		expect(buildPostBody({ publishMode: 'now', accountIds: ['a'], wait: false }).wait).toBe(false);
		expect(
			buildPostBody({ publishMode: 'now', accountIds: ['a'], wait: true }).wait,
		).toBeUndefined();
		expect(
			buildPostBody({
				publishMode: 'schedule',
				publishAt: '2026-03-01T10:00:00Z',
				accountIds: ['a'],
				wait: false,
			}).wait,
		).toBeUndefined();
	});

	it('passes dryRun through', () => {
		expect(buildPostBody({ publishMode: 'now', accountIds: ['a'], dryRun: true }).dryRun).toBe(
			true,
		);
	});

	it('rejects option keys that are neither a network nor a selected account', () => {
		expect(() =>
			buildPostBody({
				publishMode: 'now',
				accountIds: ['acc_ig'],
				platformOptions: { acc_other: { firstComment: 'x' } },
				accounts,
			}),
		).toThrow(/acc_other/);
	});

	it('rejects malformed JSON and non-object values', () => {
		expect(() => parseJsonObject('{nope', 'Platform Options')).toThrow(/valid JSON/);
		expect(() => parseJsonObject('[1]', 'Metadata')).toThrow(/JSON object/);
		expect(parseJsonObject('{}', 'Metadata')).toBeUndefined();
		expect(parseJsonObject('', 'Metadata')).toBeUndefined();
	});
});

describe('helpers', () => {
	it('knows when account platforms must be looked up', () => {
		expect(optionKeysNeedingAccounts(undefined, ['a'])).toBe(false);
		expect(optionKeysNeedingAccounts({ a: {} }, ['a'])).toBe(false);
		expect(optionKeysNeedingAccounts({ youtube: {} }, ['a'])).toBe(true);
	});

	it('skips empty media rows', () => {
		expect(buildMedia([{ source: 'id', mediaId: ' ' }, {}])).toEqual([]);
		expect(buildMedia(undefined)).toEqual([]);
	});

	it('flattens a post for the simplified output', () => {
		const simple = simplifyPost({
			id: 'pst_1',
			status: 'partial',
			text: 'Hi',
			title: null,
			publishAt: null,
			publishedAt: null,
			createdAt: '2026-01-01T00:00:00.000Z',
			metadata: {},
			targets: [
				{ id: 't1', accountId: 'a1', platform: 'youtube', status: 'published', url: 'https://y/1' },
				{
					id: 't2',
					accountId: 'a2',
					platform: 'tiktok',
					status: 'failed',
					url: null,
					error: { message: 'Video too long', category: 'user_content', source: 'user' },
				},
			],
		});
		expect(simple.platforms).toEqual(['youtube', 'tiktok']);
		expect(simple.urls).toEqual(['https://y/1']);
		expect((simple.targets as Array<{ error: string | null }>)[1].error).toBe('Video too long');
		expect(Object.keys(simple)).toHaveLength(10);
	});
});

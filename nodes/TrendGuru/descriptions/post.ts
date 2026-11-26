import type { INodeProperties } from 'n8n-workflow';
import { platformOptions, returnAllFields, simplifyField } from './common';

const composing = { show: { resource: ['post'], operation: ['create', 'validate'] } };

export const postOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['post'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Create a post',
				description: 'Publish a post now, schedule it or save it as a draft',
			},
			{
				name: 'Delete',
				value: 'delete',
				action: 'Delete a post',
				description: 'Delete a post from TrendGuru and optionally from the networks',
			},
			{
				name: 'Get',
				value: 'get',
				action: 'Get a post',
				description: 'Get a post with the result for every account',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many posts',
				description: 'Get many posts, filtered by status, network, account or date',
			},
			{
				name: 'Retry',
				value: 'retry',
				action: 'Retry a post',
				description: 'Send the failed accounts of a failed or partial post again',
			},
			{
				name: 'Validate',
				value: 'validate',
				action: 'Validate a post',
				description: 'Check a post against the rules of every network without saving it',
			},
		],
		default: 'create',
	},
];

export const postFields: INodeProperties[] = [
	{
		displayName: 'Publish',
		name: 'publishMode',
		type: 'options',
		options: [
			{ name: 'Now', value: 'now', description: 'Publish right away' },
			{ name: 'At a Set Time', value: 'schedule', description: 'Schedule the post' },
			{ name: 'Save as Draft', value: 'draft', description: 'Save without publishing' },
		],
		default: 'now',
		displayOptions: composing,
	},
	{
		displayName: 'Publish At',
		name: 'publishAt',
		type: 'dateTime',
		default: '',
		required: true,
		description:
			'When the post goes out. A value without a time zone offset is read in the time zone of the n8n server.',
		displayOptions: {
			show: { resource: ['post'], operation: ['create', 'validate'], publishMode: ['schedule'] },
		},
	},
	{
		displayName: 'Account Names or IDs',
		name: 'accountIds',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getAccounts' },
		default: [],
		description:
			'Accounts the post goes to. A draft may have none. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: composing,
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		description: 'Caption or text of the post, shared by all accounts',
		displayOptions: composing,
	},
	{
		displayName: 'Media',
		name: 'media',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Media',
		default: {},
		description: 'Images, videos or documents of the post, in order',
		displayOptions: composing,
		options: [
			{
				displayName: 'Item',
				name: 'items',
				values: [
					{
						displayName: 'Source',
						name: 'source',
						type: 'options',
						options: [
							{ name: 'URL', value: 'url', description: 'A public link to the file' },
							{
								name: 'Uploaded Media ID',
								value: 'id',
								description: "ID returned by the 'Upload' operation of the Media resource",
							},
						],
						default: 'url',
					},
					{
						displayName: 'URL',
						name: 'url',
						type: 'string',
						default: '',
						placeholder: 'e.g. https://example.com/video.mp4',
						displayOptions: { show: { source: ['url'] } },
					},
					{
						displayName: 'Type',
						name: 'type',
						type: 'options',
						options: [
							{ name: 'Detect Automatically', value: 'auto' },
							{ name: 'Document', value: 'document' },
							{ name: 'GIF', value: 'gif' },
							{ name: 'Image', value: 'image' },
							{ name: 'Video', value: 'video' },
						],
						default: 'auto',
						description: 'Set it when the link has no file extension',
						displayOptions: { show: { source: ['url'] } },
					},
					{
						displayName: 'Media ID',
						name: 'mediaId',
						type: 'string',
						default: '',
						displayOptions: { show: { source: ['id'] } },
					},
				],
			},
		],
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: composing,
		options: [
			{
				displayName: 'Dry Run',
				name: 'dryRun',
				type: 'boolean',
				default: false,
				description:
					'Whether to return the post as it would be created without saving or publishing it',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					"8 to 128 characters (letters, digits, '_', '.', ':', '-'). Repeating the same request with the same key within 24 hours returns the first post instead of creating another one. Used by 'Create' only.",
			},
			{
				displayName: 'Metadata',
				name: 'metadata',
				type: 'json',
				default: '{}',
				description: 'Your own JSON object stored with the post',
			},
			{
				displayName: 'Platform Options',
				name: 'platformOptions',
				type: 'json',
				default: '{}',
				description:
					'JSON object with settings per network or per account. Keys are network names (instagram, tiktok, youtube, facebook, twitter, linkedin) or account IDs, values are the options of that network, for example {"youtube": {"title": "My video", "visibility": "public"}, "tiktok": {"privacy": "public"}}. Account settings win over network settings.',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				placeholder: 'e.g. launch, video',
				description: 'Comma-separated labels kept in TrendGuru, not sent to the networks',
			},
			{
				displayName: 'Timezone',
				name: 'timezone',
				type: 'string',
				default: '',
				placeholder: 'e.g. Europe/Berlin',
				description: 'IANA time zone saved with the post',
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
				description: 'Title for networks that have one, such as YouTube',
			},
			{
				displayName: 'Wait for Publication',
				name: 'wait',
				type: 'boolean',
				default: true,
				description:
					"Whether to wait until the networks answer when publishing now. Turn off to return at once and follow the result with the TrendGuru Trigger or the 'Get' operation.",
			},
		],
	},
	{
		displayName: 'Post ID',
		name: 'postId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { resource: ['post'], operation: ['get', 'retry', 'delete'] } },
	},
	{
		displayName: 'Delete From Networks Too',
		name: 'fromPlatforms',
		type: 'boolean',
		default: false,
		description:
			"Whether to also remove the published copies from the networks. When a network refuses, the post stays and the output has 'deleted' set to false.",
		displayOptions: { show: { resource: ['post'], operation: ['delete'] } },
	},
	...returnAllFields('post', 'getAll'),
	simplifyField('post', ['get', 'getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['post'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Account Name or ID',
				name: 'accountId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getAccounts' },
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'From',
				name: 'from',
				type: 'dateTime',
				default: '',
				description: 'Posts scheduled (or, when not scheduled, created) at or after this time',
			},
			{
				displayName: 'Platforms',
				name: 'platform',
				type: 'multiOptions',
				options: platformOptions,
				default: [],
			},
			{
				displayName: 'Profile Name or ID',
				name: 'profileId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getProfiles' },
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Text the post contains',
			},
			{
				displayName: 'Statuses',
				name: 'status',
				type: 'multiOptions',
				options: [
					{ name: 'Draft', value: 'draft' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'In Review', value: 'review' },
					{ name: 'Partial', value: 'partial' },
					{ name: 'Published', value: 'published' },
					{ name: 'Publishing', value: 'publishing' },
					{ name: 'Scheduled', value: 'scheduled' },
				],
				default: [],
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'dateTime',
				default: '',
				description: 'Posts scheduled (or, when not scheduled, created) at or before this time',
			},
		],
	},
];

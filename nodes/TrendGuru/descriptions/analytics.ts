import type { INodeProperties } from 'n8n-workflow';

export const analyticsOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['analytics'] } },
		options: [
			{
				name: 'Get Account Analytics',
				value: 'getAccounts',
				action: 'Get account analytics',
				description: 'Get followers, engagement and content numbers of the connected accounts',
			},
			{
				name: 'Get Top Posts',
				value: 'getTopPosts',
				action: 'Get top posts',
				description: 'Get the best posts of the connected accounts for a period',
			},
		],
		default: 'getAccounts',
	},
];

export const analyticsFields: INodeProperties[] = [
	{
		displayName: 'Days',
		name: 'days',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 365 },
		default: 30,
		description: 'Length of the period, counted back from today',
		displayOptions: { show: { resource: ['analytics'] } },
	},
	{
		displayName: 'Account Names or IDs',
		name: 'accountIds',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getAccounts' },
		default: [],
		description:
			'Leave empty for all accounts. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: { resource: ['analytics'], operation: ['getAccounts'] } },
	},
	{
		displayName: 'Output',
		name: 'output',
		type: 'options',
		options: [
			{
				name: 'One Item per Account',
				value: 'accounts',
				description: 'Followers, engagement and content numbers of every account',
			},
			{
				name: 'Totals Only',
				value: 'totals',
				description: 'One item with the sums over the selected accounts',
			},
			{
				name: 'Raw Report',
				value: 'raw',
				description: 'One item with the whole response, daily series included',
			},
		],
		default: 'accounts',
		displayOptions: { show: { resource: ['analytics'], operation: ['getAccounts'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: ['analytics'], operation: ['getTopPosts'] } },
	},
	{
		displayName: 'Sort By',
		name: 'sort',
		type: 'options',
		options: [
			{ name: 'Comments', value: 'comments' },
			{ name: 'Likes', value: 'likes' },
			{ name: 'Most Recent', value: 'recent' },
			{ name: 'Saves', value: 'saves' },
			{ name: 'Shares', value: 'shares' },
			{ name: 'Views', value: 'views' },
		],
		default: 'likes',
		displayOptions: { show: { resource: ['analytics'], operation: ['getTopPosts'] } },
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['analytics'], operation: ['getTopPosts'] } },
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
				displayName: 'Source',
				name: 'source',
				type: 'options',
				options: [
					{ name: 'All Posts of the Accounts', value: 'all' },
					{ name: 'Only Posts Published Through TrendGuru', value: 'trendguru' },
				],
				default: 'all',
			},
		],
	},
];

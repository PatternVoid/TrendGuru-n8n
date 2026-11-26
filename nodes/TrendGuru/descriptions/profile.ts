import type { INodeProperties } from 'n8n-workflow';
import { returnAllFields } from './common';

export const profileOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['profile'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many profiles',
				description: 'Get many profiles, the groups that hold connected accounts',
			},
		],
		default: 'getAll',
	},
];

export const profileFields: INodeProperties[] = [
	...returnAllFields('profile', 'getAll'),
	{
		displayName: 'Include Accounts',
		name: 'includeAccounts',
		type: 'boolean',
		default: false,
		description: 'Whether to add the connected accounts to every profile',
		displayOptions: { show: { resource: ['profile'], operation: ['getAll'] } },
	},
];

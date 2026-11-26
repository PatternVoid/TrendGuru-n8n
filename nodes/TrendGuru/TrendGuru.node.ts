import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { accountFields, accountOperations } from './descriptions/account';
import { analyticsFields, analyticsOperations } from './descriptions/analytics';
import { mediaFields, mediaOperations } from './descriptions/media';
import { postFields, postOperations } from './descriptions/post';
import { profileFields, profileOperations } from './descriptions/profile';
import { usageOperations } from './descriptions/usage';
import { getAccounts, getProfiles } from './shared/loadOptions';
import type { AccountCache } from './shared/operations';
import { runOperation } from './shared/operations';
import { asNodeError, errorOutput } from './shared/transport';

export class TrendGuru implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'TrendGuru',
		name: 'trendGuru',
		icon: { light: 'file:../../icons/trendguru.svg', dark: 'file:../../icons/trendguru.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Publish and schedule posts to social networks through the TrendGuru API',
		defaults: {
			name: 'TrendGuru',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'trendGuruApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Analytics', value: 'analytics' },
					{ name: 'Media', value: 'media' },
					{ name: 'Post', value: 'post' },
					{ name: 'Profile', value: 'profile' },
					{ name: 'Usage', value: 'usage' },
				],
				default: 'post',
			},
			...postOperations,
			...accountOperations,
			...profileOperations,
			...mediaOperations,
			...analyticsOperations,
			...usageOperations,
			...postFields,
			...accountFields,
			...profileFields,
			...mediaFields,
			...analyticsFields,
		],
	};

	methods = {
		loadOptions: {
			getAccounts,
			getProfiles,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const cache: AccountCache = {};

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const result = await runOperation.call(this, resource, operation, i, cache);
				const rows: IDataObject[] = Array.isArray(result) ? result : [result];
				for (const row of rows) returnData.push({ json: row, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: errorOutput(error), pairedItem: { item: i } });
					continue;
				}
				throw asNodeError(this.getNode(), error, i);
			}
		}

		return [returnData];
	}
}

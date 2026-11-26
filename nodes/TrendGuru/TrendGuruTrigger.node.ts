import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { DEFAULT_TOLERANCE_SECONDS, SIGNATURE_HEADER, verifySignature } from './shared/signature';
import type { TriggerState } from './shared/webhook';
import {
	createSubscription,
	deleteSubscription,
	normalizeEvents,
	subscriptionExists,
} from './shared/webhook';

function selectedEvents(context: IHookFunctions): string[] {
	const events = normalizeEvents(context.getNodeParameter('events', []) as string[]);
	if (!events.length) {
		throw new NodeOperationError(context.getNode(), "'Events' is empty", {
			description: "Pick at least one event in 'Events'.",
		});
	}
	return events;
}

export class TrendGuruTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'TrendGuru Trigger',
		name: 'trendGuruTrigger',
		icon: { light: 'file:../../icons/trendguru.svg', dark: 'file:../../icons/trendguru.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description:
			'Starts the workflow when TrendGuru publishes a post, fails to or an account changes',
		defaults: {
			name: 'TrendGuru Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'trendGuruApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['post.failed'],
				description: 'TrendGuru events that start the workflow',
				options: [
					{
						name: 'Account Connected',
						value: 'account.connected',
						description: 'A social account was connected',
					},
					{
						name: 'Account Disconnected',
						value: 'account.disconnected',
						description: 'A social account was disconnected or needs reconnecting',
					},
					{
						name: 'All Events',
						value: '*',
						description: 'Every event TrendGuru sends',
					},
					{
						name: 'Analytics Synced',
						value: 'analytics.synced',
						description: 'Fresh numbers of the accounts were collected',
					},
					{
						name: 'Post Canceled',
						value: 'post.canceled',
						description: 'A scheduled post was deleted before it went out',
					},
					{
						name: 'Post Failed',
						value: 'post.failed',
						description: 'No account of the post was published',
					},
					{
						name: 'Post Partially Published',
						value: 'post.partial',
						description: 'Some accounts of the post were published and some were not',
					},
					{
						name: 'Post Published',
						value: 'post.published',
						description: 'Every account of the post was published',
					},
					{
						name: 'Post Scheduled',
						value: 'post.scheduled',
						description: 'A post was scheduled',
					},
					{
						name: 'Target Failed',
						value: 'target.failed',
						description: 'One account of a post was not published',
					},
					{
						name: 'Target Published',
						value: 'target.published',
						description: 'One account of a post was published',
					},
					{
						name: 'Trend Detected',
						value: 'trend.detected',
						description: 'The trend radar found a video taking off in one of your niches',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Include Test Pings',
						name: 'includePings',
						type: 'boolean',
						default: false,
						description:
							'Whether to start the workflow on the test delivery sent from the TrendGuru dashboard',
					},
					{
						displayName: 'Timestamp Tolerance (Seconds)',
						name: 'toleranceSeconds',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: 300,
						description:
							'Deliveries signed longer ago than this are refused. Set to 0 to accept any age.',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as TriggerState;
				const url = this.getNodeWebhookUrl('default') as string;
				return await subscriptionExists.call(this, state, url, selectedEvents(this));
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as TriggerState;
				const url = this.getNodeWebhookUrl('default') as string;
				return await createSubscription.call(this, state, url, selectedEvents(this));
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as TriggerState;
				return await deleteSubscription.call(this, state);
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject() as unknown as {
			rawBody?: Buffer;
			readRawBody?: () => Promise<void>;
		};
		const response = this.getResponseObject();
		const state = this.getWorkflowStaticData('node') as TriggerState;
		const options = this.getNodeParameter('options', {}) as IDataObject;
		const headers = this.getHeaderData() as Record<string, string | string[] | undefined>;

		if (!request.rawBody && typeof request.readRawBody === 'function') await request.readRawBody();
		const check = verifySignature({
			header: headers[SIGNATURE_HEADER],
			rawBody: request.rawBody ?? Buffer.alloc(0),
			secret: state.webhookSecret,
			toleranceSeconds:
				typeof options.toleranceSeconds === 'number'
					? options.toleranceSeconds
					: DEFAULT_TOLERANCE_SECONDS,
		});
		if (!check.valid) {
			response.status(401).json({ message: 'Signature check did not pass', reason: check.reason });
			return { noWebhookResponse: true };
		}

		let event: IDataObject;
		try {
			event = JSON.parse((request.rawBody ?? Buffer.alloc(0)).toString('utf8')) as IDataObject;
		} catch {
			response.status(400).json({ message: 'Body is not JSON' });
			return { noWebhookResponse: true };
		}
		if (event.type === 'ping' && !options.includePings) {
			response.status(200).json({ received: true });
			return { noWebhookResponse: true };
		}
		return { workflowData: [this.helpers.returnJsonArray(event)] };
	}
}

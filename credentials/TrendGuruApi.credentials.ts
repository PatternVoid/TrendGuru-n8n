import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class TrendGuruApi implements ICredentialType {
	name = 'trendGuruApi';

	displayName = 'TrendGuru API';

	icon: Icon = { light: 'file:../icons/trendguru.svg', dark: 'file:../icons/trendguru.dark.svg' };

	documentationUrl = 'https://trend.guru/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'e.g. tg_live_...',
			description:
				'Create a key in the TrendGuru dashboard under API Keys. Live keys start with tg_live_, test keys with tg_test_.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://trend.guru/api/v1',
			required: true,
			description: 'Change it only when you run TrendGuru on your own server',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/me',
			method: 'GET',
		},
	};
}

import type { INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { TrendGuru } from '../nodes/TrendGuru/TrendGuru.node';
import { TrendGuruTrigger } from '../nodes/TrendGuru/TrendGuruTrigger.node';
import driveVideo from '../templates/drive-video-to-shorts.json';
import failedAlert from '../templates/failed-post-alert.json';
import rss from '../templates/rss-to-social.json';
import sheets from '../templates/sheets-content-calendar.json';
import digest from '../templates/weekly-analytics-digest.json';

interface TemplateNode {
	name: string;
	type: string;
	typeVersion: number;
	parameters: Record<string, unknown>;
	credentials?: unknown;
}

interface Template {
	name: string;
	nodes: TemplateNode[];
	connections: Record<string, { main: Array<Array<{ node: string }>> }>;
}

const templates = { driveVideo, failedAlert, rss, sheets, digest } as unknown as Record<
	string,
	Template
>;
const own: Record<string, INodeProperties[]> = {
	'n8n-nodes-trendguru.trendGuru': new TrendGuru().description.properties,
	'n8n-nodes-trendguru.trendGuruTrigger': new TrendGuruTrigger().description.properties,
};

function visible(property: INodeProperties, parameters: Record<string, unknown>): boolean {
	const show = property.displayOptions?.show;
	if (!show) return true;
	return Object.entries(show).every(([key, allowed]) =>
		(allowed as unknown[]).includes(parameters[key]),
	);
}

describe('workflow templates', () => {
	it('use only core nodes and the TrendGuru nodes', () => {
		for (const template of Object.values(templates)) {
			for (const node of template.nodes) {
				expect(node.type.startsWith('n8n-nodes-base.') || node.type in own, node.type).toBe(true);
			}
		}
	});

	it('carry no credentials and connect only nodes that exist', () => {
		for (const template of Object.values(templates)) {
			const names = template.nodes.map((node) => node.name);
			expect(new Set(names).size).toBe(names.length);
			for (const node of template.nodes) expect(node.credentials).toBeUndefined();
			for (const [from, links] of Object.entries(template.connections)) {
				expect(names).toContain(from);
				for (const link of links.main.flat()) expect(names).toContain(link.node);
			}
		}
	});

	it('set only parameters the TrendGuru nodes define for the chosen operation', () => {
		let checked = 0;
		for (const template of Object.values(templates)) {
			for (const node of template.nodes) {
				const properties = own[node.type];
				if (!properties) continue;
				expect(node.typeVersion).toBe(1);
				for (const [name, value] of Object.entries(node.parameters)) {
					const matches = properties.filter(
						(property) => property.name === name && visible(property, node.parameters),
					);
					expect(matches.length, `${template.name}: ${node.name}.${name}`).toBe(1);
					const property = matches[0];
					if (property.type === 'options' && typeof value === 'string' && !value.startsWith('=')) {
						const values = (property.options ?? []).map(
							(option) => (option as { value: unknown }).value,
						);
						expect(values, `${node.name}.${name}`).toContain(value);
					}
					if (property.type === 'collection' && value && typeof value === 'object') {
						const allowed = (property.options ?? []).map((option) => option.name);
						for (const key of Object.keys(value))
							expect(allowed, `${node.name}.${name}`).toContain(key);
					}
					checked++;
				}
			}
		}
		expect(checked).toBeGreaterThan(20);
	});
});

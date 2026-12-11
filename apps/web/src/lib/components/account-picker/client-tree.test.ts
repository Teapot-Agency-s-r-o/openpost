import { describe, expect, it } from 'vitest';
import { highlightParts, selectionState } from './client-tree';

const channel = (id: string) => ({ id, platform: 'instagram', label: id });

describe('client tree helpers', () => {
	it('reports none, some or all selected channels', () => {
		const members = [channel('a'), channel('b')];
		expect(selectionState(members, new Set())).toBe('none');
		expect(selectionState(members, new Set(['a']))).toBe('some');
		expect(selectionState(members, new Set(['a', 'b', 'x']))).toBe('all');
	});

	it('marks matches without regard to case or accents and keeps the original text', () => {
		expect(highlightParts('Pekáreň Zlatý klas', 'pek')).toEqual([
			{ text: 'Pek', match: true },
			{ text: 'áreň Zlatý klas', match: false }
		]);
		expect(highlightParts('@pekne.pod.lipou', 'LIP pod')).toEqual([
			{ text: '@pekne.', match: false },
			{ text: 'pod', match: true },
			{ text: '.', match: false },
			{ text: 'lip', match: true },
			{ text: 'ou', match: false }
		]);
		expect(highlightParts('Teapot', '')).toEqual([{ text: 'Teapot', match: false }]);
	});
});

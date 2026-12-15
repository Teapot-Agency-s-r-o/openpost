import { getLocaleTag } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';

export interface TreeAccount {
	id: string;
	platform: string;
	/** Display name such as the handle or alias. */
	label: string;
	/** Network name as people read it, e.g. "Instagram via Zernio"; defaults to the platform name. */
	platformName?: string;
	avatarUrl?: string | null;
}

export interface TreeClient {
	id: string;
	name: string;
	isDefault?: boolean;
	members: TreeAccount[];
}

export type SelectionState = 'none' | 'some' | 'all';

export function selectionState(
	members: TreeAccount[],
	selected: ReadonlySet<string>
): SelectionState {
	const count = members.filter((member) => selected.has(member.id)).length;
	if (count === 0) return 'none';
	return count === members.length ? 'all' : 'some';
}

function pluralCategory(count: number): 'one' | 'few' | 'other' {
	const category = new Intl.PluralRules(getLocaleTag()).select(count);
	return category === 'one' || category === 'few' ? category : 'other';
}

export function channelsLabel(count: number): string {
	const category = pluralCategory(count);
	if (category === 'one') return m.picker_tree_channels_one({ count });
	if (category === 'few') return m.picker_tree_channels_few({ count });
	return m.picker_tree_channels_other({ count });
}

export function clientsLabel(count: number): string {
	const category = pluralCategory(count);
	if (category === 'one') return m.picker_tree_clients_one({ count });
	if (category === 'few') return m.picker_tree_clients_few({ count });
	return m.picker_tree_clients_other({ count });
}

/** "u 2 klientov" / "at 2 clients". */
export function atClientsLabel(count: number): string {
	return count === 1
		? m.picker_tree_at_clients_one({ count })
		: m.picker_tree_at_clients_other({ count });
}

/** "1 z 2 kanálov". */
export function ofChannelsLabel(selected: number, total: number): string {
	return total === 1
		? m.picker_tree_of_channels_one({ selected, total })
		: m.picker_tree_of_channels_other({ selected, total });
}

/** Trigger text: "3 kanály · 2 klienti" (clients are left out when no channel has one). */
export function selectionSummary(channels: number, clients: number): string {
	return clients > 0
		? `${channelsLabel(channels)} · ${clientsLabel(clients)}`
		: channelsLabel(channels);
}

function fold(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

export interface HighlightPart {
	text: string;
	match: boolean;
}

/** Splits text so the parts matching any search term (ignoring case and accents) can be marked. */
export function highlightParts(text: string, query: string): HighlightPart[] {
	const terms = fold(query).trim().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return [{ text, match: false }];
	const chars = Array.from(text);
	let folded = '';
	const origin: number[] = [];
	chars.forEach((char, index) => {
		const piece = fold(char);
		for (let i = 0; i < piece.length; i++) origin.push(index);
		folded += piece;
	});
	const marked = new Array<boolean>(chars.length).fill(false);
	for (const term of terms) {
		let from = 0;
		for (;;) {
			const at = folded.indexOf(term, from);
			if (at < 0) break;
			for (let i = at; i < at + term.length; i++) marked[origin[i]!] = true;
			from = at + term.length;
		}
	}
	const parts: HighlightPart[] = [];
	chars.forEach((char, index) => {
		const last = parts[parts.length - 1];
		if (last && last.match === marked[index]) last.text += char;
		else parts.push({ text: char, match: marked[index]! });
	});
	return parts;
}

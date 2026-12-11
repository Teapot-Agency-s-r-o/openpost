import { browser } from '$app/env';
import { readLocalStorage, writeLocalStorage } from '#lib/safe-storage.ts';
import { isOverviewStatus, type OverviewStatus } from '#lib/publications/overview-status.ts';

export type PublicationView = 'list' | 'grid' | 'calendar';
/** One chip of the posts overview: every post, or the posts of one status. */
export type PublicationListTab = 'all' | OverviewStatus;
const storageKey = 'openpost-publication-view';
const listTabStorageKey = 'openpost-publication-list-tab';

/** Reads a `?tab=` value. The old `drafts` tab maps to the draft status. */
export function parseListTab(value: string | null | undefined): PublicationListTab | null {
	if (value === 'all') return 'all';
	if (value === 'drafts') return 'draft';
	return isOverviewStatus(value) ? value : null;
}

function savedListTab(): PublicationListTab {
	if (!browser) return 'all';
	return parseListTab(readLocalStorage(listTabStorageKey)) ?? 'all';
}

function savedView(): PublicationView {
	if (!browser) return 'list';
	const value = readLocalStorage(storageKey);
	return value === 'calendar' || value === 'grid' ? value : 'list';
}

class PublicationViewPreference {
	current = $state<PublicationView>(savedView());
	listTab = $state<PublicationListTab>(savedListTab());
	get listHref() {
		return this.listTab === 'all' ? '/publications' : `/publications?tab=${this.listTab}`;
	}
	get gridHref() {
		return `${this.listHref}${this.listHref.includes('?') ? '&' : '?'}view=grid`;
	}
	get href() {
		return this.current === 'calendar'
			? '/calendar'
			: this.current === 'grid'
				? this.gridHref
				: this.listHref;
	}
	rememberListTab(tab: PublicationListTab) {
		this.listTab = tab;
		writeLocalStorage(listTabStorageKey, tab);
	}
	remember(view: PublicationView) {
		this.current = view;
		writeLocalStorage(storageKey, view);
	}
}

export const publicationView = new PublicationViewPreference();

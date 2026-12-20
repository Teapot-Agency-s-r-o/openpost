import { readLocalStorage, writeLocalStorage } from '#lib/safe-storage.ts';
import type { releaseHighlights } from '../../../../../scripts/release-highlights.ts';

// Teapot Social keeps upstream's What's new hidden: its highlights are the English
// OpenPost changelog with links to openpo.st, which our users and clients must not see.
export const releaseNotesEnabled = false;

declare const __OPENPOST_RELEASES__: ReturnType<typeof releaseHighlights>;

const [pending, ...published] = __OPENPOST_RELEASES__;
const tag = globalThis.document?.querySelector<HTMLMetaElement>(
	'meta[name="openpost-version"]'
)?.content;
const installed = /^v?(\d+\.\d+\.\d+)$/.exec(tag ?? '')?.[1];

function newer(version: string, previous: string) {
	return version.localeCompare(previous, 'en', { numeric: true }) > 0;
}

// A tagged image still has its own highlights in Unreleased. Rebuilds of a
// recorded tag must never display changes intended for a later version.
const history = published.filter((release) => !installed || !newer(release.version, installed));
if (installed && history[0]?.version !== installed) {
	const notes = newer(installed, published[0].version) ? pending : { groups: [], total: 0 };
	history.unshift({ ...notes, version: installed, date: '' });
}

class Releases {
	readonly history = history;
	open = $state(false);
	unread = $state(false);
	#key = '';

	watch(userID: string | undefined) {
		this.open = false;
		this.unread = false;
		if (!releaseNotesEnabled || !installed || !userID) return;
		this.#key = 'openpost-release-seen:' + userID;
		const refresh = () => {
			this.unread = newer(installed, readLocalStorage(this.#key) ?? '');
		};
		refresh();
		const onStorage = (event: StorageEvent) => {
			if (event.key === this.#key) refresh();
		};
		window.addEventListener('storage', onStorage);
		return () => window.removeEventListener('storage', onStorage);
	}

	dismiss() {
		if (installed && this.unread && newer(installed, readLocalStorage(this.#key) ?? '')) {
			writeLocalStorage(this.#key, installed);
		}
		this.unread = false;
	}

	show() {
		if (!releaseNotesEnabled) return;
		this.dismiss();
		this.open = true;
	}
}

export const releases = new Releases();

import { createContext } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { m } from '#lib/paraglide/messages.js';

interface UnsavedChangesSource {
	message: string;
	discardable: boolean;
	guardWorkspaceSwitch: boolean;
	onDiscard?: () => void | Promise<void>;
	onPrompt?: () => void;
	onStay?: () => void;
	onSave?: () => Promise<string | null>;
}

/** A question the app's unsaved-changes dialog is asking right now. */
export interface UnsavedChangesRequest {
	message: string;
	/** Work that cannot be dropped: the dialog only explains why the user must wait. */
	blocking: boolean;
	canSave?: boolean;
	saving?: boolean;
	error?: string;
}

export class UnsavedChangesContext {
	private sources = new SvelteMap<string, UnsavedChangesSource>();
	private pending: {
		request: UnsavedChangesRequest;
		sources: UnsavedChangesSource[];
		resolve: (discard: boolean) => void;
	} | null = $state.raw(null);

	get hasChanges(): boolean {
		return this.sources.size > 0;
	}

	get hasBlockingChanges(): boolean {
		for (const source of this.sources.values()) {
			if (!source.discardable) return true;
		}
		return false;
	}

	/** The open question, or null when no dialog should show. */
	get request(): UnsavedChangesRequest | null {
		return this.pending?.request ?? null;
	}

	set(
		key: string,
		dirty: boolean,
		message: string,
		options: Partial<Omit<UnsavedChangesSource, 'message'>> = {}
	): void {
		if (dirty) {
			this.sources.set(key, {
				message,
				discardable: options.discardable ?? true,
				guardWorkspaceSwitch: options.guardWorkspaceSwitch ?? true,
				onDiscard: options.onDiscard,
				onPrompt: options.onPrompt,
				onStay: options.onStay,
				onSave: options.onSave
			});
		} else this.sources.delete(key);
	}

	clear(key: string): void {
		this.sources.delete(key);
	}

	/**
	 * Ask the user whether to drop unsaved changes. Resolves true when there is
	 * nothing to lose or the user chose to discard; registered discard handlers
	 * run before it resolves. Blocking work always resolves false. Pass a key when
	 * only that source is being closed, such as a panel over a page with its own edits.
	 */
	confirmDiscard(
		context: 'navigation' | 'workspace-switch' = 'navigation',
		key?: string
	): Promise<boolean> {
		const sources = [...this.sources]
			.filter(([name]) => key === undefined || name === key)
			.map(([, source]) => source)
			.filter((source) => context !== 'workspace-switch' || source.guardWorkspaceSwitch);
		if (sources.length === 0) return Promise.resolve(true);
		if (this.pending?.request.saving) return Promise.resolve(false);
		if (this.pending) void this.answer(false);
		const blockingSource = sources.find((source) => !source.discardable);
		const request: UnsavedChangesRequest = blockingSource
			? { message: blockingSource.message, blocking: true }
			: { message: sources[0]?.message ?? '', blocking: false };
		if (!request.blocking && sources.length === 1 && sources[0]?.onSave) {
			request.canSave = true;
		}
		return new Promise((resolve) => {
			this.pending = { request, sources, resolve };
			for (const source of sources) source.onPrompt?.();
		});
	}

	/** Answer the open question from the dialog. */
	async answer(discard: boolean): Promise<void> {
		const pending = this.pending;
		if (!pending || pending.request.saving) return;
		this.pending = null;
		const confirmed = discard && !pending.request.blocking;
		try {
			if (confirmed) {
				for (const source of pending.sources) await source.onDiscard?.();
			} else {
				for (const source of pending.sources) source.onStay?.();
			}
			pending.resolve(confirmed);
		} catch {
			pending.resolve(false);
		}
	}

	async saveAndLeave(): Promise<void> {
		const pending = this.pending;
		const save = pending?.sources[0]?.onSave;
		if (!pending?.request.canSave || pending.request.saving || !save) return;
		const request = { ...pending.request, saving: true, error: '' };
		this.pending = { ...pending, request };
		let error: string | null;
		try {
			error = await save();
		} catch {
			error = m.compose_save_draft_failed();
		}
		if (error) {
			this.pending = { ...pending, request: { ...request, saving: false, error } };
			return;
		}
		this.pending = null;
		pending.resolve(true);
	}
}

export const [getUnsavedChanges, setUnsavedChanges] = createContext<UnsavedChangesContext>();

export function getOptionalUnsavedChanges(): UnsavedChangesContext | null {
	try {
		return getUnsavedChanges();
	} catch {
		return null;
	}
}

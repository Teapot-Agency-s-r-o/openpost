export interface ClientMemoryTransport {
	load(): Promise<ClientSelection | null>;
	save(clientIds: string[]): Promise<ClientSelection | null>;
}

export interface ClientSelection {
	clientIds: string[];
	recentClientIds: string[];
}

/**
 * Remembers, per person and on the server, which clients the posts list and
 * the calendar were last narrowed to. Both pages seed their client filter from
 * it and write back each choice, so a new sign-in on any device opens the same
 * client again.
 */
export class ClientMemory {
	/** The first read has finished, with or without a saved choice. */
	ready = $state(false);
	/** Clients last selected; empty means all clients. */
	savedIds = $state<string[]>([]);
	/** Clients worked with most recently, newest first. */
	recentIds = $state<string[]>([]);
	/** Set when the person has an account to remember for. */
	userID = $state('');

	#transport: ClientMemoryTransport;
	#epoch = 0;
	#queue: Promise<void> = Promise.resolve();

	constructor(transport: ClientMemoryTransport) {
		this.#transport = transport;
	}

	/** Called whenever the signed-in person changes, including sign-out. */
	identify(userID: string) {
		if (userID === this.userID) return;
		this.#epoch += 1;
		this.userID = userID;
		this.ready = false;
		this.savedIds = [];
		this.recentIds = [];
		if (userID) void this.#read(this.#epoch);
	}

	async #read(epoch: number) {
		let loaded: ClientSelection | null = null;
		try {
			loaded = await this.#transport.load();
		} catch {
			loaded = null;
		}
		if (epoch !== this.#epoch) return;
		if (loaded) {
			this.savedIds = loaded.clientIds;
			this.recentIds = loaded.recentClientIds;
		}
		this.ready = true;
	}

	/** Remembers a choice at once locally and then on the server. */
	remember(clientIds: string[]) {
		if (!this.userID) return;
		const ids = [...new Set(clientIds)];
		this.savedIds = ids;
		if (ids.length > 0) {
			this.recentIds = [...ids, ...this.recentIds.filter((id) => !ids.includes(id))].slice(0, 5);
		}
		const epoch = this.#epoch;
		this.#queue = this.#queue
			.then(async () => {
				if (epoch !== this.#epoch) return;
				const saved = await this.#transport.save(ids);
				// Keep the server's recent order when no newer choice was made meanwhile.
				if (saved && epoch === this.#epoch && sameIds(this.savedIds, saved.clientIds)) {
					this.recentIds = saved.recentClientIds;
				}
			})
			.catch(() => undefined);
	}
}

function sameIds(a: string[], b: string[]) {
	return a.length === b.length && a.every((id, index) => id === b[index]);
}

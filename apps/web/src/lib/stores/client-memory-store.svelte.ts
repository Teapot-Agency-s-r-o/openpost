import { browser } from '$app/env';
import { client } from '#lib/api/client.ts';
import { auth } from '#lib/stores/auth.ts';
import { ClientMemory, type ClientMemoryTransport } from './client-memory.svelte.ts';

const apiTransport: ClientMemoryTransport = {
	async load() {
		const { data, error } = await client.GET('/user/preferences');
		if (error || !data) return null;
		return { clientIds: data.client_ids ?? [], recentClientIds: data.recent_client_ids ?? [] };
	},
	async save(clientIds) {
		const { data, error } = await client.PUT('/user/preferences', {
			body: { client_ids: clientIds }
		});
		if (error || !data) return null;
		return { clientIds: data.client_ids ?? [], recentClientIds: data.recent_client_ids ?? [] };
	}
};

export const clientMemory = new ClientMemory(apiTransport);

if (browser) {
	auth.subscribe((state) =>
		clientMemory.identify(state.isAuthenticated ? (state.user?.id ?? '') : '')
	);
}

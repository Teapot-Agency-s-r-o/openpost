import { describe, expect, it, vi } from 'vitest';
import { ClientMemory, type ClientMemoryTransport } from './client-memory.svelte';

function transport(initial = { clientIds: [] as string[], recentClientIds: [] as string[] }) {
	const saved: string[][] = [];
	const api: ClientMemoryTransport = {
		load: vi.fn(async () => initial),
		save: vi.fn(async (ids: string[]) => {
			saved.push(ids);
			return {
				clientIds: ids,
				recentClientIds: [...ids, ...initial.recentClientIds.filter((id) => !ids.includes(id))]
			};
		})
	};
	return { api, saved };
}

describe('client memory', () => {
	it('restores what the server remembers once a person is known', async () => {
		const { api } = transport({ clientIds: ['pekaren'], recentClientIds: ['pekaren', 'sperk'] });
		const memory = new ClientMemory(api);
		expect(memory.ready).toBe(false);
		memory.identify('user-1');
		await vi.waitFor(() => expect(memory.ready).toBe(true));
		expect(memory.savedIds).toEqual(['pekaren']);
		expect(memory.recentIds).toEqual(['pekaren', 'sperk']);
	});

	it('remembers a choice, moves it to the top of the recent list and saves it on the server', async () => {
		const { api, saved } = transport({ clientIds: [], recentClientIds: ['pekaren', 'sperk'] });
		const memory = new ClientMemory(api);
		memory.identify('user-1');
		await vi.waitFor(() => expect(memory.ready).toBe(true));
		memory.remember(['sperk']);
		expect(memory.savedIds).toEqual(['sperk']);
		expect(memory.recentIds).toEqual(['sperk', 'pekaren']);
		await vi.waitFor(() => expect(saved).toEqual([['sperk']]));
		// All clients is a choice too, and keeps the recent list.
		memory.remember([]);
		expect(memory.savedIds).toEqual([]);
		expect(memory.recentIds).toEqual(['sperk', 'pekaren']);
		await vi.waitFor(() => expect(saved).toEqual([['sperk'], []]));
	});

	it('forgets everything when another person signs in and ignores late answers', async () => {
		const releases: Array<(value: { clientIds: string[]; recentClientIds: string[] }) => void> = [];
		const api: ClientMemoryTransport = {
			load: vi.fn(
				() =>
					new Promise<{ clientIds: string[]; recentClientIds: string[] }>((resolve) => {
						releases.push(resolve);
					})
			),
			save: vi.fn(async () => null)
		};
		const memory = new ClientMemory(api);
		memory.identify('user-1');
		memory.identify('user-2');
		// The first person's answer arrives after the second person signed in.
		releases[0]!({ clientIds: ['late'], recentClientIds: ['late'] });
		await Promise.resolve();
		expect(memory.savedIds).toEqual([]);
		memory.identify('');
		expect(memory.ready).toBe(false);
		memory.remember(['x']);
		expect(memory.savedIds).toEqual([]);
		expect(api.save).not.toHaveBeenCalled();
	});
});

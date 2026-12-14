import { m } from '#lib/paraglide/messages.js';
import type { PublicationMessageQueryAPI } from '@openpost/query-catalog';
import { client } from '#lib/api/client.ts';
import { queryGET } from './transport';

export const publicationMessageQueryAPI: PublicationMessageQueryAPI = {
	async list(_workspaceId, publicationId, channel, signal) {
		const { data } = await queryGET({
			signal,
			fallback: m.comm_load_failed(),
			request: (requestSignal) =>
				client.GET('/publications/{id}/messages', {
					params: { path: { id: publicationId }, query: { channel } },
					signal: requestSignal
				})
		});
		return data ?? [];
	}
};

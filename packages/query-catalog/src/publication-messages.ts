import type { components } from "@openpost/api-contract";
import type { QueryFunctionContext } from "@tanstack/query-core";
import { openPostWorkspaceKey } from "./keys";
import { openPostQueryPolicy, liveQueryStaleTime } from "./policies";

export type PublicationMessage = components["schemas"]["PublicationMessageResponse"];
export type PublicationMessageChannel = "internal" | "client";
export interface PublicationMessageQueryAPI {
  list(
    workspaceId: string,
    publicationId: string,
    channel: PublicationMessageChannel,
    signal: AbortSignal,
  ): Promise<PublicationMessage[]>;
}
export const publicationMessageKeys = {
  list: (workspaceId: string, publicationId: string, channel: PublicationMessageChannel) =>
    openPostWorkspaceKey(workspaceId, "publication-messages", publicationId, channel),
};
/** One thread of a post. The client thread also holds the review feedback of that post. */
export function publicationMessagesQueryOptions(
  api: PublicationMessageQueryAPI,
  workspaceId: string,
  publicationId: string,
  channel: PublicationMessageChannel,
) {
  const queryKey = publicationMessageKeys.list(workspaceId, publicationId, channel);
  return {
    ...openPostQueryPolicy(liveQueryStaleTime),
    queryKey,
    enabled: Boolean(workspaceId && publicationId),
    queryFn: ({ signal }: QueryFunctionContext<typeof queryKey>) =>
      api.list(workspaceId, publicationId, channel, signal),
  };
}

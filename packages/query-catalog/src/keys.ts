export type ActivityPublicationBucket = "scheduled" | "published" | "failed" | "draft";
/** Activity list scope: one bucket, or "all" for every bucket together. */
export type ActivityPublicationScope = ActivityPublicationBucket | "all";

/** Optional server-side narrowing of an activity list; empty values mean no filter. */
export interface ActivityPublicationFilters {
  readonly platform?: string;
  readonly socialAccountIds?: readonly string[];
  readonly reviewStates?: readonly string[];
}

/** Stable, comparable form of the filters for query keys; undefined when no filter is set. */
export function normalizeActivityFilters(
  filters: ActivityPublicationFilters | undefined,
): ActivityPublicationFilters | undefined {
  if (!filters) return undefined;
  const platform = filters.platform?.trim() ?? "";
  const socialAccountIds = [...new Set(filters.socialAccountIds ?? [])].sort();
  const reviewStates = [...new Set(filters.reviewStates ?? [])].sort();
  if (!platform && socialAccountIds.length === 0 && reviewStates.length === 0) return undefined;
  return {
    ...(platform ? { platform } : {}),
    ...(socialAccountIds.length ? { socialAccountIds } : {}),
    ...(reviewStates.length ? { reviewStates } : {}),
  };
}

export interface QueryPage {
  readonly limit: number;
  readonly cursor?: string;
}

const rootKey = ["openpost", "v1"] as const;

export function openPostWorkspaceKey<const Segments extends readonly unknown[]>(
  workspaceId: string,
  ...segments: Segments
) {
  return [...rootKey, "workspace", workspaceId, ...segments] as const;
}

const publicationActivityRootKey = (workspaceId: string) =>
  [...openPostWorkspaceKey(workspaceId), "publications", "list", "activity"] as const;
const publicationActivityKey = (workspaceId: string, bucket: ActivityPublicationScope) =>
  [...publicationActivityRootKey(workspaceId), bucket] as const;

export const openPostQueryKeys = {
  all: rootKey,
  capabilities: () => [...rootKey, "capabilities"] as const,
  postBuilder: () => [...rootKey, "post-builder"] as const,
  publications: {
    all: (workspaceId: string) => [...openPostWorkspaceKey(workspaceId), "publications"] as const,
    list: (workspaceId: string) =>
      [...openPostWorkspaceKey(workspaceId), "publications", "list"] as const,
    activityRoot: publicationActivityRootKey,
    activityAll: publicationActivityKey,
    activity: (
      workspaceId: string,
      bucket: ActivityPublicationScope,
      page: QueryPage,
      search = "",
      filters?: ActivityPublicationFilters,
      accountId = "",
    ) => {
      const normalized = normalizeActivityFilters(filters);
      return [
        ...publicationActivityKey(workspaceId, bucket),
        {
          cursor: page.cursor ?? "",
          limit: page.limit,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(normalized ? { filters: normalized } : {}),
          ...(accountId ? { accountId } : {}),
        },
      ] as const;
    },
    /** Per-status totals for the posts overview chips. Lives under the activity root so it refreshes with it. */
    activityCounts: (workspaceId: string, search = "", filters?: ActivityPublicationFilters) =>
      [
        ...publicationActivityRootKey(workspaceId),
        "counts",
        {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(normalizeActivityFilters(filters)
            ? { filters: normalizeActivityFilters(filters) }
            : {}),
        },
      ] as const,
    version: (workspaceId: string, renditionId: string) =>
      [...openPostWorkspaceKey(workspaceId), "publications", "version", renditionId] as const,
    detail: (workspaceId: string, publicationId: string) =>
      [...openPostWorkspaceKey(workspaceId), "publications", "detail", publicationId] as const,
  },
  jobs: {
    failed: (workspaceId: string) =>
      [...openPostWorkspaceKey(workspaceId), "jobs", "failed"] as const,
    failedPage: (workspaceId: string, page: QueryPage) =>
      [
        ...openPostWorkspaceKey(workspaceId),
        "jobs",
        "failed",
        { cursor: page.cursor ?? "", limit: page.limit },
      ] as const,
  },
  calendar: {
    all: (workspaceId: string) => [...openPostWorkspaceKey(workspaceId), "calendar"] as const,
    range: (workspaceId: string, from: string, before: string, limit: number) =>
      [...openPostWorkspaceKey(workspaceId), "calendar", "range", { before, from, limit }] as const,
  },
  accounts: (workspaceId: string) => [...openPostWorkspaceKey(workspaceId), "accounts"] as const,
  socialSets: (workspaceId: string) =>
    [...openPostWorkspaceKey(workspaceId), "social-sets"] as const,
};

export function isOpenPostActivityQueryKey(queryKey: readonly unknown[]): boolean {
  if (
    queryKey[0] !== rootKey[0] ||
    queryKey[1] !== rootKey[1] ||
    queryKey[2] !== "workspace" ||
    typeof queryKey[3] !== "string"
  ) {
    return false;
  }

  return (
    (queryKey[4] === "publications" && queryKey[5] === "list" && queryKey[6] === "activity") ||
    (queryKey[4] === "jobs" && queryKey[5] === "failed")
  );
}

export function isOpenPostDraftActivityQueryKey(queryKey: readonly unknown[]): boolean {
  return (
    isOpenPostActivityQueryKey(queryKey) &&
    queryKey[4] === "publications" &&
    queryKey[7] === "draft"
  );
}

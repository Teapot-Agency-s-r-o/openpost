<script lang="ts">
	import { Tip } from '@openpost/ui/components/tooltip';
	import { resolve } from '$app/paths';
	import { appBranding } from '#lib/app-branding.svelte.ts';
	import { publicationMasonry } from '#lib/publication-masonry.ts';
	import { publicationPreviewMedia } from '#lib/publication-preview.ts';
	import { Checkbox } from '@openpost/ui/components/checkbox';
	import { Label } from '@openpost/ui/components/label';
	import BatchScheduleDialog from '#lib/components/batch-schedule-dialog.svelte';
	import BatchReviewDialog from './batch-review-dialog.svelte';
	import { canSendForReview, reviewPostLabel } from './batch-review';
	import PublicationDraftGallery from '#lib/components/publication-draft-gallery.svelte';
	import PublicationViewSwitch from '#lib/components/publication-view-switch.svelte';
	import CopyButton from '#lib/components/copy-button.svelte';
	import Disclosure from '#lib/components/disclosure.svelte';
	import ListSearch from '#lib/components/list-search.svelte';
	import OverviewFilters from '#lib/components/overview-filters.svelte';
	import ClientMemoryBanner from '#lib/components/client-memory-banner.svelte';
	import { clientMemory } from '#lib/stores/client-memory-store.svelte.ts';
	import OverviewStatusBadge from '#lib/components/overview-status-badge.svelte';
	import OverviewThumbnail from '#lib/components/overview-thumbnail.svelte';
	import {
		isDraftStatus,
		overviewStatus,
		overviewStatuses,
		overviewStatusScope,
		overviewStatusScopes,
		type OverviewStatus
	} from '#lib/publications/overview-status.ts';
	import { goto } from '$app/navigation';
	import { ThemeIcon } from '@openpost/ui/themes/icons/index';
	import { page } from '$app/state';
	import { onDestroy, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { client, type SocialAccount } from '#lib/api/client.ts';
	import type { components } from '#lib/api/types.js';
	import { workspaceCtx } from '#lib/stores/workspace.svelte.ts';
	import { isConfinedApprover } from '#lib/app-navigation.ts';
	import { auth, type AuthIdentityToken } from '#lib/stores/auth.ts';
	import { ui } from '#lib/stores/ui.svelte.ts';
	import { publicationActivityOccurrence } from '#lib/publication-calendar.ts';
	import { accountCountLabel } from '#lib/calendar/account-count.ts';
	import {
		publicationView,
		parseListTab,
		type PublicationListTab
	} from '#lib/stores/publication-view.svelte.ts';
	import { Button } from '@openpost/ui/components/button';
	import * as Tooltip from '@openpost/ui/components/tooltip';
	import PageContainer from '#lib/components/page-container.svelte';
	import EmptyState from '#lib/components/empty-state.svelte';
	import InlineNotice from '#lib/components/inline-notice.svelte';
	import PublicationDeliveryCard from '#lib/components/publication-delivery-card.svelte';
	import SocialAccountAvatar from '#lib/components/social-account-avatar.svelte';
	import { deliveryRecoveryAction } from '#lib/delivery-presentation.ts';
	import { buildDeliveryReport } from '#lib/delivery-report.ts';
	import { toUserMessage } from '#lib/errors.ts';
	import { createComposerPublicationClient } from '#lib/composer/publication-client.ts';
	import * as ContextMenu from '@openpost/ui/components/context-menu';
	import ObjectActionsMenu from '#lib/components/object-actions-menu.svelte';
	import ObjectMenuEntries from '#lib/components/object-menu-entries.svelte';
	import type { ObjectMenuEntry } from '#lib/components/object-menu-entries.svelte';
	import DestructiveConfirmDialog from '#lib/components/destructive-confirm-dialog.svelte';
	import PlanDraftDialog from '#lib/calendar/plan-draft-dialog.svelte';
	import type { PlannableDraft } from '#lib/calendar/draft-plan.ts';
	import type { DestructiveActionOutcome } from '#lib/destructive-action-outcome.ts';
	import { requestDestructiveAction } from '#lib/destructive-action.ts';
	import {
		copyPublicationLink,
		duplicatePublicationAsDraft
	} from '#lib/publications/post-actions.ts';
	import RepeatPostDialog from '#lib/workflows/repeat-post-dialog.svelte';
	import { publicationDeleteKind, publicationMenuEntries } from '#lib/publications/post-menu.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocaleTag } from '#lib/i18n.ts';
	import { resolveAppPath } from '#lib/app-path.ts';
	import { dismissToast, showToast } from '#lib/toast.ts';
	import { formatSocialAccountName, getPlatformName } from '#lib/utils.ts';
	import { createInfiniteQuery, createQuery, type InfiniteData } from '@tanstack/svelte-query';
	import {
		activityPublicationCountsQueryOptions,
		activityPublicationsInfiniteQueryOptions,
		failedJobsInfiniteQueryOptions,
		openPostQueryKeys,
		seedPublicationDetail,
		workspaceAccountsQueryOptions,
		workspaceSocialSetsQueryOptions,
		type ActivityPublicationBucket
	} from '@openpost/query-catalog';
	import type { QueryPageResult } from '@openpost/query-catalog';
	import { queryAPI } from '#lib/query/api.ts';
	import { queryClient } from '#lib/query/client.ts';
	import { QueryProjectionTracker } from '#lib/query/projection.ts';
	import {
		PublicationOperationScope,
		type PublicationOperation
	} from './publication-operation-scope';

	type Publication = components['schemas']['PublicationResponse'];
	let repeatTarget = $state.raw<Publication | null>(null);
	type ActivityDestination = NonNullable<Publication['renditions']>[number];
	type ActivityChip = PublicationListTab;
	type DestinationFilters = { platform?: string; socialAccountIds?: string[] };
	type ListFilters = DestinationFilters & { reviewStates?: string[] };
	type ActivityPageState = { total: number; nextCursor: string };
	type ActivityItem = {
		publication: Publication;
		id: string;
		publication_id: string;
		href: string;
		content: string;
		status: string;
		scheduled_at?: string;
		actual_run_at?: string;
		created_at: string;
		isThread: boolean;
		postCount: number;
		destinations: ActivityDestination[];
		overview: OverviewStatus;
		platforms: string[];
		clientNames: string[];
	};

	type JobLog = {
		id: string;
		type: string;
		status: string;
		publication_id?: string;
		payload?: string;
		run_at: string;
		last_error?: string;
	};

	let selecting = $state(false);
	let selectedIds = $state<string[]>([]);
	$effect(() => {
		void [currentWorkspaceID, activeChip];
		untrack(() => {
			selectedIds = [];
			selecting = false;
		});
	});
	let accounts = $state.raw<SocialAccount[]>([]);
	let retryingDestination = $state('');
	let retryingGroup = $state('');
	let successMessage = $state('');
	let hasLoaded = $state(false);
	let error = $state('');
	let queryError = $state('');
	let searchQuery = $state('');
	let clientIds = $state<string[]>([]);
	let channel = $state('all');
	let dataWorkspaceID = $state('');
	let dataViewKey = $state('');
	let dataRequestSequence = 0;
	let destinationActionSequence = 0;
	const failureDismissalToastIDs = new Set<string | number>();
	const missingRowMedia = new SvelteSet<string>();
	const inventoryView = $derived(page.url.searchParams.get('view') === 'grid' ? 'grid' : 'list');
	const requestedTab = page.url.searchParams.get('tab');
	let activeChip = $state<ActivityChip>(parseListTab(requestedTab) ?? publicationView.listTab);
	$effect(() => {
		if (page.route.id !== '/publications') return;
		const selected =
			parseListTab(page.url.searchParams.get('tab')) ?? untrack(() => publicationView.listTab);
		activeChip = selected;
		publicationView.rememberListTab(selected);
	});
	function selectActivityChip(value: ActivityChip) {
		activeChip = value;
		publicationView.rememberListTab(value);
		if (page.route.id !== '/publications') return;
		const url = new URL(page.url.href);
		if (value === 'all') url.searchParams.delete('tab');
		else url.searchParams.set('tab', value);
		void goto(url, { replace: true, reset: false });
	}
	const publicationPageSize = 40;
	const jobPageSize = 50;
	const operationScope = new PublicationOperationScope<AuthIdentityToken | undefined>();
	type ActivityOperation = PublicationOperation<AuthIdentityToken | undefined>;

	const currentWorkspaceID = $derived(workspaceCtx.currentWorkspace?.id ?? '');
	const chipScope = $derived(
		activeChip === 'all' ? { bucket: 'all' as const } : overviewStatusScope(activeChip)
	);
	const activeActivityBucket = $derived(chipScope.bucket);
	const searchTerm = $derived(searchQuery.trim());
	const activeViewKey = $derived(
		[activeChip, searchTerm, [...clientIds].sort().join(','), channel].join('|')
	);
	// A confined client cannot read client groups (the server answers 403), so the
	// page never asks. They get no client filter and no remembered-client banner.
	const confinedClient = $derived(isConfinedApprover(workspaceCtx.currentWorkspace));
	const socialSetsQuery = createQuery(() => {
		const options = workspaceSocialSetsQueryOptions(queryAPI, currentWorkspaceID);
		return confinedClient ? { ...options, enabled: false } : options;
	});
	const clientGroups = $derived(socialSetsQuery.data ?? []);
	const selectedGroups = $derived(clientGroups.filter((group) => clientIds.includes(group.id)));
	const groupAccounts = $derived(
		selectedGroups.length > 0
			? new Set(
					selectedGroups.flatMap((group) =>
						(group.accounts ?? []).map((member) => member.social_account_id)
					)
				)
			: null
	);
	const hasDestinationFilters = $derived(groupAccounts !== null || channel !== 'all');
	// Clients with no connected accounts match nothing; an empty list would mean "no filter".
	const destinationFilters = $derived.by(() => {
		const filters: DestinationFilters = {};
		if (channel !== 'all') filters.platform = channel;
		if (groupAccounts !== null)
			filters.socialAccountIds = groupAccounts.size > 0 ? [...groupAccounts] : ['none'];
		return filters;
	});
	const listFilters = $derived.by(() => {
		const filters: ListFilters = { ...destinationFilters };
		if (chipScope.reviewStates) filters.reviewStates = chipScope.reviewStates;
		return filters;
	});
	const publicationsInfinite = createInfiniteQuery(() =>
		activityPublicationsInfiniteQueryOptions(queryAPI, currentWorkspaceID, activeActivityBucket, {
			limit: publicationPageSize,
			search: searchTerm,
			filters: listFilters
		})
	);
	const failedJobsInfinite = createInfiniteQuery(() => ({
		...failedJobsInfiniteQueryOptions(queryAPI, currentWorkspaceID, { limit: jobPageSize }),
		enabled: Boolean(currentWorkspaceID && activeChip === 'failed')
	}));
	const countsQuery = createQuery(() =>
		activityPublicationCountsQueryOptions(queryAPI, currentWorkspaceID, overviewStatusScopes, {
			search: searchTerm,
			filters: destinationFilters
		})
	);
	const statusCounts = $derived(countsQuery.data);
	const totalCount = $derived(
		statusCounts
			? overviewStatuses.reduce((sum, status) => sum + statusCounts[status], 0)
			: undefined
	);
	// Pages stay in the Query cache under the workspace+scope+filters key, so revisits
	// and chip switches reuse fetched pages instead of refetching page one.
	const posts = $derived.by(() => {
		const seen = new Set<string>();
		const items: ActivityItem[] = [];
		for (const page of publicationsInfinite.data?.pages ?? []) {
			for (const publication of page.items) {
				if (seen.has(publication.id)) continue;
				seen.add(publication.id);
				items.push(activityItem(publication));
			}
		}
		return items;
	});
	const channels = $derived(
		[
			...new Set([
				...accounts.map((account) => account.platform),
				...posts.flatMap((post) => post.destinations.map((destination) => destination.platform))
			])
		]
			.sort((a, b) => getPlatformName(a).localeCompare(getPlatformName(b)))
			.map((platform) => ({ value: platform, label: getPlatformName(platform) }))
	);
	$effect(() => {
		void currentWorkspaceID;
		clientIds = [];
		channel = 'all';
	});
	// Reopen on the client the person worked with last, remembered on the server.
	let clientsRestored = $state(false);
	let clientRestoreKey = '';
	$effect(() => {
		if (!clientMemory.ready || !socialSetsQuery.data || clientRestoreKey === currentWorkspaceID)
			return;
		clientRestoreKey = currentWorkspaceID;
		const groups = socialSetsQuery.data;
		const ids = clientMemory.savedIds.filter((id) => groups.some((group) => group.id === id));
		untrack(() => {
			clientIds = ids;
			clientsRestored = ids.length > 0;
		});
	});
	function rememberClients(ids: string[]) {
		clientsRestored = false;
		clientMemory.remember(ids);
	}
	$effect(() => {
		void [clientIds, channel, activeChip];
		selectedIds = [];
	});
	function clearDestinationFilters() {
		clientIds = [];
		channel = 'all';
		rememberClients([]);
	}
	function matchesDestinationFilter(destination: ActivityDestination) {
		return (
			(groupAccounts === null || groupAccounts.has(destination.social_account_id)) &&
			(channel === 'all' || destination.platform === channel)
		);
	}

	// The server returns newest first; scheduled posts read best soonest first.
	const visiblePosts = $derived(
		activeChip === 'scheduled'
			? posts.toSorted((a, b) => timestamp(a.scheduled_at) - timestamp(b.scheduled_at))
			: activeChip === 'published'
				? posts.toSorted(
						(a, b) =>
							timestamp(b.actual_run_at || b.scheduled_at || b.created_at) -
							timestamp(a.actual_run_at || a.scheduled_at || a.created_at)
					)
				: posts
	);
	const failedPosts = $derived(activeChip === 'failed' ? visiblePosts : []);
	const failureGroups = $derived.by(() => {
		const groups = new SvelteMap<
			string,
			{
				key: string;
				label: string;
				postIDs: SvelteSet<string>;
				items: { post: ActivityItem; destination: ActivityDestination }[];
				samplePost: ActivityItem;
				sampleDestination: ActivityDestination;
			}
		>();
		for (const post of failedPosts) {
			for (const destination of post.destinations.filter(
				(item) =>
					matchesDestinationFilter(item) &&
					['retry', 'manual_resolution'].includes(
						deliveryRecoveryAction(item.delivery, item.status)
					)
			)) {
				const recovery = deliveryRecoveryAction(destination.delivery, destination.status);
				// A post that needs editing is its own recovery unit; transient and
				// review failures group by account and cause across posts.
				const scope = failureNeedsEdit(destination) ? `edit:${post.id}` : 'all';
				const key = `${destination.social_account_id}:${recovery}:${scope}:${destination.delivery?.error_code || destination.delivery?.error_kind || 'failed'}`;
				const group = groups.get(key) ?? {
					key,
					label: destinationName(destination),
					postIDs: new SvelteSet<string>(),
					items: [],
					samplePost: post,
					sampleDestination: destination
				};
				group.postIDs.add(post.id);
				group.items.push({ post, destination });
				groups.set(key, group);
			}
		}
		const priority = new Map([
			['manual_resolution', 0],
			['retry', 1]
		]);
		return [...groups.values()].toSorted(
			(left, right) =>
				(priority.get(
					deliveryRecoveryAction(left.sampleDestination.delivery, left.sampleDestination.status)
				) ?? 2) -
				(priority.get(
					deliveryRecoveryAction(right.sampleDestination.delivery, right.sampleDestination.status)
				) ?? 2)
		);
	});
	const draftChip = $derived(activeChip !== 'all' && isDraftStatus(activeChip));
	const selectedDrafts = $derived(
		selectedIds.flatMap((id) => visiblePosts.find((post) => post.id === id) ?? [])
	);
	const reviewPosts = $derived(
		selectedDrafts
			.filter((post) => canSendForReview(post.publication))
			.map((post) => ({
				id: post.id,
				revision: post.publication.revision,
				label: reviewPostLabel(post.publication.title, post.content)
			}))
	);
	const activePosts = $derived(visiblePosts);
	const failedJobs = $derived<JobLog[]>(
		(failedJobsInfinite.data?.pages ?? []).flatMap((page) => page.items)
	);
	const publicationPage = $derived<ActivityPageState>({
		total: publicationsInfinite.data?.pages[0]?.total ?? 0,
		nextCursor: publicationsInfinite.data?.pages.at(-1)?.nextCursor ?? ''
	});
	const failedJobsPage = $derived<ActivityPageState>({
		total: failedJobsInfinite.data?.pages[0]?.total ?? 0,
		nextCursor: failedJobsInfinite.data?.pages.at(-1)?.nextCursor ?? ''
	});
	// A confined client cannot read the workspace's connected accounts.
	const accountsQuery = createQuery(() => {
		const options = workspaceAccountsQueryOptions(queryAPI, currentWorkspaceID);
		return confinedClient ? { ...options, enabled: false } : options;
	});
	// Derived from isFetching: true during background refetches too. Never pass
	// this to PageContainer `loading` (use `initialLoading`); it would flash the
	// skeleton over cached content on every refresh.
	const loading = $derived(
		(publicationsInfinite.isFetching && !publicationsInfinite.isFetchingNextPage) ||
			accountsQuery.isFetching ||
			(activeChip === 'failed' &&
				failedJobsInfinite.isFetching &&
				!failedJobsInfinite.isFetchingNextPage)
	);

	const visibleError = $derived(error || queryError);
	// A disabled query stays "pending" forever, so it must not hold the skeleton.
	const initialQueriesSettled = $derived(
		!publicationsInfinite.isPending &&
			(confinedClient || !accountsQuery.isPending) &&
			(activeChip !== 'failed' || !failedJobsInfinite.isPending)
	);
	const currentViewLoaded = $derived(
		hasLoaded &&
			dataWorkspaceID === currentWorkspaceID &&
			dataViewKey === activeViewKey &&
			initialQueriesSettled
	);
	const initialLoading = $derived(
		!currentViewLoaded && !visibleError && (loading || Boolean(currentWorkspaceID))
	);
	// Queries pause instead of erroring when the device is offline. Surface the
	// waiting state in the page copy so a cold offline load does not look stuck.
	const offlinePaused = $derived(
		(publicationsInfinite.fetchStatus === 'paused' || accountsQuery.fetchStatus === 'paused') &&
			!currentViewLoaded &&
			!visibleError
	);
	const accountsProjection = new QueryProjectionTracker();

	$effect(() => {
		const workspaceId = currentWorkspaceID;
		const viewKey = activeViewKey;
		if (dataWorkspaceID === workspaceId && dataViewKey === viewKey) return;
		untrack(() => {
			dismissFailureDismissalToasts();
			operationScope.supersedeView();
			destinationActionSequence += 1;
			retryingDestination = '';
			dataRequestSequence++;
			const workspaceChanged = dataWorkspaceID !== workspaceId;
			dataWorkspaceID = workspaceId;
			dataViewKey = viewKey;
			hasLoaded = false;
			error = '';
			queryError = '';
			successMessage = '';
			if (workspaceChanged) {
				accounts = [];
			}
		});
	});

	$effect(() => {
		// Infinite pages are keyed by workspace+bucket, so arriving data always
		// belongs to the current view. Mark loaded once the first page lands.
		if (publicationsInfinite.data && !hasLoaded) {
			untrack(() => {
				hasLoaded = true;
			});
		}
	});

	$effect(() => {
		const data = accountsQuery.data;
		if (!accountsProjection.shouldProject(data, currentWorkspaceID)) return;
		untrack(() => {
			accounts = data;
		});
	});

	$effect(() => {
		if (publicationsInfinite.isError) {
			queryError = m.activity_failed_posts();
			return;
		}
		if (!initialQueriesSettled) {
			queryError = '';
			return;
		}
		if (activeChip === 'failed' && failedJobsInfinite.isError) {
			queryError = m.activity_failed_jobs();
			return;
		}
		if (accountsQuery.isError) {
			if (!accountsQuery.data) accounts = [];
			queryError = m.activity_failed_accounts();
			return;
		}
		queryError = '';
	});

	async function loadData() {
		dataRequestSequence++;
		error = '';
		queryError = '';
		await Promise.all([
			publicationsInfinite.refetch(),
			accountsQuery.refetch(),
			countsQuery.refetch(),
			...(activeChip === 'failed' ? [failedJobsInfinite.refetch()] : [])
		]);
	}

	async function loadMorePublicationHistory() {
		if (
			!publicationsInfinite.hasNextPage ||
			publicationsInfinite.isFetchingNextPage ||
			publicationsInfinite.isPending
		)
			return;
		error = '';
		try {
			await publicationsInfinite.fetchNextPage();
		} catch (cause) {
			error = cause instanceof Error ? cause.message : m.activity_failed_posts();
		}
	}

	async function loadMoreFailedJobs() {
		if (
			!failedJobsInfinite.hasNextPage ||
			failedJobsInfinite.isFetchingNextPage ||
			failedJobsInfinite.isPending
		)
			return;
		error = '';
		try {
			await failedJobsInfinite.fetchNextPage();
		} catch (cause) {
			error = cause instanceof Error ? cause.message : m.activity_failed_jobs();
		}
	}

	function timestamp(value?: string) {
		return value ? new Date(value).getTime() : 0;
	}

	function formatDateTime(value?: string) {
		if (!value) return '';
		return new Date(value).toLocaleString(getLocaleTag(), {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			timeZone: workspaceCtx.settings.timezone || 'UTC'
		});
	}

	function postCountLabel(count: number) {
		return count === 1
			? m.activity_thread_post_one({ count })
			: m.calendar_day_posts_summary({ count });
	}

	/** Clients (social sets) a post goes to, by destination account; falls back to the set it was made for. */
	function clientNamesFor(publication: Publication, destinations: ActivityDestination[]) {
		const accountIDs = new Set(destinations.map((destination) => destination.social_account_id));
		const names = clientGroups
			.filter((group) =>
				(group.accounts ?? []).some((member) => accountIDs.has(member.social_account_id))
			)
			.map((group) => group.name);
		if (names.length > 0) return names;
		const fallback = clientGroups.find((group) => group.id === publication.social_set_id);
		return fallback ? [fallback.name] : [];
	}

	function activityItem(publication: Publication): ActivityItem {
		const segments = publication.segments ?? [];
		const body =
			publication.source_text.trim() ||
			segments.find((segment) => segment.body.trim())?.body.trim() ||
			publication.title.trim() ||
			m.common_untitled_post();
		const title = publication.title.trim();
		const content =
			publication.status === 'published' && title && !body.startsWith(title)
				? `${title} · ${body}`
				: body;
		const isThread = publication.intent === 'thread' || segments.length > 1;
		const destinations = publication.renditions ?? [];
		return {
			publication,
			id: publication.id,
			publication_id: publication.id,
			href: `/publications/${encodeURIComponent(publication.id)}`,
			content,
			status: publication.status,
			scheduled_at: publication.scheduled_at,
			actual_run_at: publication.actual_run_at,
			created_at: publication.created_at,
			isThread,
			postCount: Math.max(1, segments.length),
			destinations,
			overview: overviewStatus(publication),
			platforms: [...new Set(destinations.map((destination) => destination.platform))],
			clientNames: clientNamesFor(publication, destinations)
		};
	}

	function emptyTitleFor(chip: ActivityChip) {
		switch (chip) {
			case 'scheduled':
				return m.activity_empty_scheduled_title();
			case 'published':
				return m.activity_empty_published_title();
			case 'failed':
				return m.activity_empty_failed_title();
			case 'draft':
				return m.activity_empty_drafts_title();
			default:
				return m.overview_empty_posts();
		}
	}

	function postActionTitle(post: ActivityItem) {
		return post.isThread ? `${post.content} · ${postCountLabel(post.postCount)}` : post.content;
	}

	function truncate(value: string, max = 180) {
		return value.length > max ? `${value.slice(0, max).trim()}…` : value;
	}

	function failedJobHref(job: JobLog) {
		if (job.publication_id) {
			return `/publications/${encodeURIComponent(job.publication_id)}`;
		}
		if (!job.payload) return '';
		try {
			const payload = JSON.parse(job.payload);
			if (payload.publication_id) {
				return `/publications/${encodeURIComponent(payload.publication_id)}`;
			}
			return '';
		} catch {
			return '';
		}
	}

	function destinationAccount(destination: ActivityDestination) {
		return accounts.find((account) => account.id === destination.social_account_id);
	}

	function destinationName(destination: ActivityDestination) {
		const account = destinationAccount(destination);

		return (
			formatSocialAccountName(
				account?.account_username,
				account?.platform ?? destination.platform
			) ||
			account?.slug ||
			destination.platform
		);
	}

	function destinationState(destination: ActivityDestination) {
		return destination.delivery?.state || destination.status;
	}

	function deliverySummaryParts(post: ActivityItem): string[] {
		const destinations = post.destinations ?? [];
		const published = destinations.filter((destination) =>
			['success', 'published', 'live'].includes(destinationState(destination))
		).length;
		const failed = destinations.filter((destination) =>
			['failed', 'rejected', 'manual_resolution'].includes(destinationState(destination))
		).length;
		const parts: string[] = [];
		if (published > 0) parts.push(m.activity_delivery_published_count({ count: published }));
		if (failed > 0) parts.push(m.activity_delivery_failed_count({ count: failed }));
		return parts;
	}

	function failureNeedsEdit(destination: ActivityDestination) {
		return (
			deliveryRecoveryAction(destination.delivery, destination.status) === 'retry' &&
			(destination.error_action === 'edit' || destination.delivery?.error_kind === 'validation')
		);
	}

	function destinationActionLabel(destination: ActivityDestination) {
		switch (deliveryRecoveryAction(destination.delivery, destination.status)) {
			case 'retry':
				return failureNeedsEdit(destination)
					? m.publication_delivery_edit_retry()
					: m.publication_delivery_retry();
			case 'manual_resolution':
				return m.publication_delivery_review_destination();
			default:
				return '';
		}
	}

	function captureActivityOperation(workspaceId: string, viewKey: string): ActivityOperation {
		return operationScope.capture(auth.captureIdentity(), workspaceId, viewKey);
	}

	function activityActorIsCurrent(operation: ActivityOperation) {
		return operationScope.actorIsCurrent(operation, (identity) => auth.isIdentityCurrent(identity));
	}

	function activityViewIsCurrent(operation: ActivityOperation) {
		return operationScope.viewIsCurrent(operation, {
			workspaceId: currentWorkspaceID,
			viewKey: dataViewKey === activeViewKey ? dataViewKey : '',
			isIdentityCurrent: (identity) => auth.isIdentityCurrent(identity)
		});
	}

	function removePostFromCache(workspaceId: string, publicationId: string) {
		// Every cached activity list of this workspace drops the post, whatever its filters.
		for (const scope of ['scheduled', 'published', 'failed', 'draft', 'all'] as const) {
			queryClient.setQueriesData<InfiniteData<QueryPageResult<Publication>>>(
				{ queryKey: openPostQueryKeys.publications.activityAll(workspaceId, scope) },
				(cached) =>
					cached && {
						...cached,
						pages: cached.pages.map((page, index) => ({
							...page,
							items: page.items.filter((item) => item.id !== publicationId),
							total: index === 0 ? Math.max(0, page.total - 1) : page.total
						}))
					}
			);
		}

		void queryClient.invalidateQueries({
			queryKey: openPostQueryKeys.publications.activityRoot(workspaceId)
		});
	}

	function invalidateActivity(workspaceId: string, activities?: ActivityPublicationBucket[]) {
		ui.invalidatePublications(
			{ workspaceId, scopes: ['activity'], activities },
			{ immediate: true }
		);
	}

	function dismissFailureDismissalToasts() {
		for (const toastID of failureDismissalToastIDs) dismissToast(toastID);
		failureDismissalToastIDs.clear();
	}

	async function reconcileActivityPublication(
		operation: ActivityOperation,
		publicationId: string,
		activities?: ActivityPublicationBucket[]
	) {
		if (!activityActorIsCurrent(operation)) return false;
		const queryKey = openPostQueryKeys.publications.detail(operation.workspaceId, publicationId);
		await queryClient.cancelQueries({ queryKey, exact: true });
		if (!activityActorIsCurrent(operation)) return false;
		await queryClient.invalidateQueries({ queryKey, exact: true, refetchType: 'none' });
		if (!activityActorIsCurrent(operation)) return false;
		invalidateActivity(operation.workspaceId, activities);
		return true;
	}

	async function runDestinationAction(post: ActivityItem, destination: ActivityDestination) {
		const recovery = deliveryRecoveryAction(destination.delivery, destination.status);
		if (recovery === 'retry' && post.publication_id) {
			const workspaceId = currentWorkspaceID;
			const viewKey = dataViewKey;
			if (!workspaceId || !viewKey) return;
			const operation = captureActivityOperation(workspaceId, viewKey);
			const actionSequence = ++destinationActionSequence;
			const key = `${post.id}:${destination.social_account_id}:${destination.target_key}`;
			retryingDestination = key;
			error = '';
			successMessage = '';
			try {
				const { error: retryError } = await client.POST(
					'/publications/{id}/renditions/{account_id}/retry',
					{
						params: {
							path: {
								id: post.publication_id,
								account_id: destination.social_account_id
							},
							query: { target_key: destination.target_key }
						}
					}
				);

				if (retryError) {
					throw new Error(retryError.detail || m.activity_delivery_failed());
				}

				if (
					!(await reconcileActivityPublication(operation, post.publication_id, [
						'failed',
						'scheduled'
					]))
				)
					return;

				if (actionSequence === destinationActionSequence && activityViewIsCurrent(operation)) {
					successMessage = m.activity_retry_queued();
					await loadData();
				}
			} catch (cause) {
				if (actionSequence === destinationActionSequence && activityViewIsCurrent(operation)) {
					error = toUserMessage(cause, m.activity_delivery_failed());
				}
			} finally {
				if (actionSequence === destinationActionSequence && activityViewIsCurrent(operation)) {
					retryingDestination = '';
				}
			}
			return;
		}
		if (recovery === 'manual_resolution') {
			await goto(
				resolveAppPath(`/settings?tab=accounts&account_id=${destination.social_account_id}`)
			);
			return;
		}
	}

	// Reused across clicks so a second tap cannot create a second draft.
	const editRetryKeys = new SvelteMap<string, string>();

	/** Validation failures cannot succeed on retry: open an editable copy in the composer. */
	async function editAndRetry(post: ActivityItem) {
		const workspaceId = currentWorkspaceID;
		if (!workspaceId) return;
		error = '';
		successMessage = '';
		let key = editRetryKeys.get(post.id);
		if (!key) {
			key = crypto.randomUUID();
			editRetryKeys.set(post.id, key);
		}
		const outcome = await duplicatePublicationAsDraft(post.publication, {
			idempotencyKey: key,
			failureMessage: m.publication_edit_retry_failed()
		});
		if (outcome.status === 'failed') {
			error = outcome.message;
			return;
		}
		if (outcome.status === 'created') {
			await goto(resolveAppPath(`/publications/${encodeURIComponent(outcome.draft.id)}`));
		}
	}

	const duplicateKeys = new SvelteMap<string, string>();
	let duplicatingId = $state('');
	let deleteTarget = $state.raw<Publication | null>(null);
	let deleteDialogOpen = $state(false);
	const canEditPosts = $derived(Boolean(workspaceCtx.currentWorkspace?.can_edit));
	const deleteTargetKind = $derived(
		deleteTarget ? publicationDeleteKind(deleteTarget, canEditPosts) : null
	);

	let planDialogOpen = $state(false);
	let draftToPlan = $state.raw<PlannableDraft | null>(null);
	// Planning needs this workspace's loaded timezone, as in the sidebar planner.
	const canPlanDrafts = $derived(
		canEditPosts &&
			Boolean(currentWorkspaceID) &&
			workspaceCtx.settingsWorkspaceID === currentWorkspaceID
	);
	const planTimeZone = $derived(
		workspaceCtx.settingsWorkspaceID === currentWorkspaceID
			? workspaceCtx.settings.timezone || 'UTC'
			: 'UTC'
	);

	$effect(() => {
		void currentWorkspaceID;
		planDialogOpen = false;
	});

	function planDraftEntry(publication: Publication): ObjectMenuEntry[] {
		if (!canPlanDrafts || publication.status !== 'draft') return [];
		return [
			{
				kind: 'item',
				id: 'plan',
				label: m.calendar_plan_draft_action(),
				icon: 'calendar',
				run: () => {
					draftToPlan = {
						id: publication.id,
						workspaceId: publication.workspace_id,
						revision: publication.revision,
						title: publication.title.trim() || m.common_untitled_post(),
						scheduledAt: publication.scheduled_at ?? ''
					};
					planDialogOpen = true;
				}
			}
		];
	}

	function postMenuEntries(post: ActivityItem) {
		return publicationMenuEntries(post.publication, {
			canEdit: canEditPosts,
			onOpen: () => void goto(resolveAppPath(post.href)),
			onRepeat: () => {
				repeatTarget = post.publication;
			},
			onDuplicate: () => void duplicatePost(post.publication),
			duplicating: duplicatingId === post.publication.id,
			onCopyLink: () => void copyPublicationLink(post.publication),
			onDelete: (event) => requestPostDelete(event, post.publication),
			extra: planDraftEntry(post.publication)
		});
	}

	async function duplicatePost(publication: Publication) {
		if (duplicatingId) return;
		const identity = auth.captureIdentity();
		let key = duplicateKeys.get(publication.id);
		if (!key) {
			key = crypto.randomUUID();
			duplicateKeys.set(publication.id, key);
		}
		duplicatingId = publication.id;
		try {
			const outcome = await duplicatePublicationAsDraft(publication, {
				idempotencyKey: key,
				isCurrent: () =>
					auth.isIdentityCurrent(identity) && currentWorkspaceID === publication.workspace_id
			});
			if (outcome.status === 'failed') {
				showToast(outcome.message, 'error');
			} else if (outcome.status === 'created') {
				duplicateKeys.delete(publication.id);
				const draftHref = resolveAppPath(`/publications/${encodeURIComponent(outcome.draft.id)}`);
				showToast(m.publication_draft_created(), 'success', {
					actionLabel: m.common_open_draft(),
					onAction: () => void goto(draftHref)
				});
			}
		} finally {
			duplicatingId = '';
		}
	}

	function requestPostDelete(event: MouseEvent, publication: Publication) {
		deleteTarget = publication;
		// Shift skips the confirmation for drafts, as in the day posts drawer.
		void requestDestructiveAction(
			{ shiftKey: event.shiftKey && publication.status === 'draft' },
			() => (deleteDialogOpen = true),
			deletePost
		);
	}

	async function deletePost(): Promise<DestructiveActionOutcome> {
		const target = deleteTarget;
		if (!target) return { ok: false };
		const kind = publicationDeleteKind(target, canEditPosts);
		try {
			await createComposerPublicationClient(target.workspace_id).delete(target.id, target.revision);
		} catch (cause) {
			return { ok: false, message: toUserMessage(cause, m.day_posts_delete_failed()) };
		}
		ui.invalidatePublications(
			{ workspaceId: target.workspace_id, scopes: ['activity', 'calendar', 'drafts'] },
			{ immediate: true }
		);
		deleteTarget = null;
		return {
			ok: true,
			successMessage: kind === 'remove' ? m.publication_remove_success() : m.common_post_deleted()
		};
	}

	async function runGroupAction(group: {
		items: { post: ActivityItem; destination: ActivityDestination }[];
		key: string;
	}) {
		const [first] = group.items;
		if (!first) return;
		if (failureNeedsEdit(first.destination)) {
			await editAndRetry(first.post);
			return;
		}
		retryingGroup = group.key;
		try {
			for (const item of group.items) await runDestinationAction(item.post, item.destination);
		} finally {
			retryingGroup = '';
		}
	}

	async function dismissFailedPost(post: ActivityItem) {
		if (!post.publication_id) return;
		const workspaceId = currentWorkspaceID;
		const viewKey = dataViewKey;
		if (!workspaceId || !viewKey) return;
		const operation = captureActivityOperation(workspaceId, viewKey);
		error = '';
		const publicationID = post.publication_id;
		try {
			const response = await client.POST('/publications/{id}/failure-dismissal', {
				params: { path: { id: publicationID } }
			});
			if (response.error) {
				if (activityViewIsCurrent(operation)) {
					error = response.error.detail || m.activity_dismiss_failed_error();
				}
				return;
			}
			if (!(await reconcileActivityPublication(operation, publicationID, ['failed']))) return;
			if (!activityViewIsCurrent(operation)) return;
			removePostFromCache(operation.workspaceId, post.id);
			const toastID = showToast(m.activity_dismissed_failed(), 'success', {
				actionLabel: m.common_undo(),
				onAction: () => {
					failureDismissalToastIDs.delete(toastID);
					if (!activityViewIsCurrent(operation)) return;
					void (async () => {
						const restored = await client.DELETE('/publications/{id}/failure-dismissal', {
							params: { path: { id: publicationID } }
						});
						if (restored.error) {
							if (activityViewIsCurrent(operation)) {
								error = restored.error.detail || m.activity_dismiss_failed_error();
							}
							return;
						}
						if (!(await reconcileActivityPublication(operation, publicationID, ['failed']))) return;
						if (activityViewIsCurrent(operation)) await loadData();
					})();
				}
			});
			failureDismissalToastIDs.add(toastID);
		} catch {
			if (activityViewIsCurrent(operation)) error = m.activity_dismiss_failed_error();
		}
	}

	onDestroy(() => {
		dismissFailureDismissalToasts();
		dataRequestSequence += 1;
		destinationActionSequence += 1;
		operationScope.destroy();
	});
</script>

{#snippet deliveryDetails(post: ActivityItem, accountDestinations: ActivityDestination[])}
	{@const summaryParts = deliverySummaryParts(post)}
	{@const destinationStatuses = new Set(
		post.destinations?.map((destination) => destination.status)
	)}
	{#if post.destinations?.length && (post.status === 'failed' || destinationStatuses.has('failed') || destinationStatuses.size > 1 || post.destinations.length > accountDestinations.length)}
		<Disclosure
			summary={m.activity_delivery_details()}
			open={post.status === 'failed'}
			class="mt-1 rounded-lg"
			summaryClass="text-xs font-normal text-muted-foreground hover:text-foreground"
		>
			{#snippet summaryEnd()}
				{#if summaryParts.length}
					<span class="font-normal text-muted-foreground">{summaryParts.join(' · ')}</span>
				{/if}
			{/snippet}
			<div class="border-t border-border">
				{#if post.status === 'failed'}
					<div class="flex flex-wrap items-center justify-between gap-2 border-b py-2">
						<div class="ms-auto flex items-center gap-1">
							<CopyButton
								variant="ghost"
								size="sm"
								class="h-8 text-xs"
								value={buildDeliveryReport(post, destinationName)}
								scopeKey={`${workspaceCtx.currentWorkspace?.id}:${post.id}`}
								label={m.activity_copy_report()}
								successLabel={m.activity_report_copied()}
								errorMessage={m.activity_report_copy_failed()}
								fallbackLabel={m.activity_copy_report()}
							/>
							<Button
								variant="ghost"
								size="sm"
								class="h-8 text-xs"
								onclick={() => dismissFailedPost(post)}
							>
								{m.common_dismiss()}
							</Button>
						</div>
					</div>
				{/if}
				<div class="divide-y divide-border/70">
					{#each post.destinations as destination (destination.id)}
						<PublicationDeliveryCard
							rendition={destination}
							destinationLabel={destinationName(destination)}
							accountAvatarUrl={destinationAccount(destination)?.account_avatar_url}
							variant="compact"
						/>
					{/each}
				</div>
			</div>
		</Disclosure>
	{/if}
{/snippet}

{#snippet destinationMarks(
	post: ActivityItem,
	accountDestinations: ActivityDestination[],
	placement: 'row' | 'meta' = 'row'
)}
	{#if post.destinations?.length}
		<span
			class={[
				'shrink-0 items-center gap-1',
				placement === 'row' ? 'hidden sm:flex' : 'flex sm:hidden'
			]}
		>
			<span class="sr-only">{accountCountLabel(accountDestinations.length)}</span>
			<span class="flex items-center -space-x-1.5" aria-hidden="true">
				{#each accountDestinations.slice(0, 4) as destination (destination.social_account_id)}
					{@const account = destinationAccount(destination)}
					<Tip label={destinationName(destination)}>
						{#snippet trigger(tipProps)}
							<span {...tipProps} tabindex="-1" class="rounded-full ring-2 ring-background">
								<SocialAccountAvatar
									name={destinationName(destination)}
									platform={destination.platform}
									avatarUrl={account?.account_avatar_url}
									size="sm"
								/>
							</span>
						{/snippet}
					</Tip>
				{/each}
				{#if accountDestinations.length > 4}
					<span
						class="flex size-6 items-center justify-center rounded-full border border-border bg-muted text-xs font-medium text-muted-foreground ring-2 ring-background"
					>
						+{accountDestinations.length - 4}
					</span>
				{/if}
			</span>
		</span>
	{/if}
{/snippet}

{#snippet postList(items: ActivityItem[], emptyTitle: string)}
	{#if items.length === 0}
		<EmptyState
			themeIconRole="file"
			title={hasDestinationFilters
				? m.posts_filter_empty()
				: searchTerm
					? m.engagement_no_posts_found()
					: emptyTitle}
			actionLabel={hasDestinationFilters
				? m.common_clear_filters()
				: searchTerm
					? undefined
					: m.common_new_post()}
			onAction={hasDestinationFilters
				? clearDestinationFilters
				: searchTerm
					? undefined
					: () => {
							// Teapot: since 9.31 the composer lives on its own page, as in upstream's Posts.
							if (ui.startNewPost()) void goto(resolveAppPath('/'));
						}}
			variant="muted"
		/>
	{:else if draftChip && inventoryView === 'grid'}
		<PublicationDraftGallery
			publications={items.map((post) => post.publication)}
			{accounts}
			{selecting}
			bind:selectedIds
		/>
	{:else if items.length > 0}
		<div
			class={inventoryView === 'grid'
				? 'publication-masonry'
				: 'divide-y overflow-hidden rounded-xl border bg-card text-card-foreground'}
			use:publicationMasonry={inventoryView === 'grid'}
			data-testid={inventoryView === 'grid' ? 'publication-grid' : 'publication-list'}
		>
			{#each items as post (post.id)}
				{@const accountDestinations = [
					...new Map(
						post.destinations.map((destination) => [destination.social_account_id, destination])
					).values()
				]}
				<ContextMenu.Root>
					<ContextMenu.Trigger disabled={inventoryView === 'grid'}>
						{#snippet child({ props })}
							<article
								{...props}
								class={[
									'group min-w-0 hover:bg-muted/30',
									inventoryView === 'grid'
										? 'overflow-hidden rounded-xl border bg-card p-3 text-card-foreground sm:p-4'
										: 'px-3 py-1.5 sm:px-4'
								]}
							>
								{#if inventoryView === 'grid'}
									{@const gridMedia = publicationPreviewMedia(post.publication)}
									<div class="flex min-h-8 items-center gap-2 text-xs">
										{#if draftChip && selecting}
											<Label
												for={`post-select-${post.id}`}
												class="-ms-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center"
												><Checkbox
													id={`post-select-${post.id}`}
													aria-label={m.batch_select_post()}
													checked={selectedIds.includes(post.id)}
													disabled={!selectedIds.includes(post.id) && selectedIds.length >= 20}
													onCheckedChange={(checked) => {
														selectedIds =
															checked === true
																? [...selectedIds, post.id]
																: selectedIds.filter((id) => id !== post.id);
													}}
												/></Label
											>
										{/if}
										<OverviewStatusBadge status={post.overview} />
										<span aria-hidden="true" class="text-muted-foreground">·</span>
										<time
											datetime={publicationActivityOccurrence(post)}
											class="min-w-0 truncate text-muted-foreground"
										>
											{formatDateTime(publicationActivityOccurrence(post))}
										</time>
										{#if !draftChip}
											<Button
												variant="ghost"
												size="icon-sm"
												class="ms-auto -me-1.5 shrink-0 text-muted-foreground hover:text-foreground"
												onclick={() => goto(resolveAppPath(post.href))}
												aria-label={!canEditPosts ||
												post.status === 'published' ||
												post.status === 'publishing'
													? m.activity_view_post({ title: truncate(postActionTitle(post), 40) })
													: m.activity_edit_post({ title: truncate(postActionTitle(post), 40) })}
											>
												<ThemeIcon
													role={!canEditPosts ||
													post.status === 'published' ||
													post.status === 'publishing'
														? 'eye'
														: 'edit'}
													class="size-4"
												/>
											</Button>
										{/if}
									</div>
									<a
										href={resolveAppPath(post.href)}
										dir="auto"
										class="mt-1.5 line-clamp-6 block rounded-sm text-sm leading-6 break-words whitespace-pre-line text-foreground focus-visible:outline-2 focus-visible:outline-ring"
									>
										{post.content}
									</a>
									{#if gridMedia && !missingRowMedia.has(gridMedia.id)}
										<OverviewThumbnail
											media={gridMedia}
											platforms={post.platforms}
											missing={missingRowMedia}
											class="mt-3 aspect-video w-full rounded-lg"
										/>
									{/if}
									{#if post.isThread || post.clientNames.length || post.destinations?.length}
										<div
											class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground"
										>
											{#if post.destinations?.length}
												<Tip label={accountDestinations.map(destinationName).join(', ')}>
													{#snippet trigger(tipProps)}
														<span
															{...tipProps}
															tabindex="-1"
															class="flex items-center -space-x-1.5"
														>
															<span class="sr-only"
																>{accountDestinations.map(destinationName).join(', ')}</span
															>
															{#each accountDestinations.slice(0, 5) as destination (destination.social_account_id)}
																{@const account = destinationAccount(destination)}
																<span class="rounded-full ring-2 ring-card" aria-hidden="true">
																	<SocialAccountAvatar
																		name={destinationName(destination)}
																		platform={destination.platform}
																		avatarUrl={account?.account_avatar_url}
																		size="sm"
																	/>
																</span>
															{/each}
															{#if accountDestinations.length > 5}
																<span
																	class="flex size-6 items-center justify-center rounded-full bg-muted text-xs font-medium ring-2 ring-card"
																	aria-hidden="true">+{accountDestinations.length - 5}</span
																>
															{/if}
														</span>
													{/snippet}
												</Tip>
											{/if}
											{#if post.isThread}<span>{postCountLabel(post.postCount)}</span>{/if}
											{#if post.clientNames.length}<span class="font-medium text-foreground/80"
													>{post.clientNames.join(', ')}</span
												>{/if}
										</div>
									{/if}
									{@render deliveryDetails(post, accountDestinations)}
								{:else}
									{@const rowMedia = publicationPreviewMedia(post.publication)}
									<div class="flex min-h-11 items-center gap-3">
										{#if draftChip && selecting}
											<Label
												for={`post-select-${post.id}`}
												class="flex min-h-11 min-w-11 shrink-0 items-center justify-center"
												><Checkbox
													id={`post-select-${post.id}`}
													aria-label={m.batch_select_post()}
													checked={selectedIds.includes(post.id)}
													disabled={!selectedIds.includes(post.id) && selectedIds.length >= 20}
													onCheckedChange={(checked) => {
														selectedIds =
															checked === true
																? [...selectedIds, post.id]
																: selectedIds.filter((id) => id !== post.id);
													}}
												/></Label
											>
										{/if}
										<OverviewThumbnail
											media={rowMedia}
											platforms={post.platforms}
											missing={missingRowMedia}
											class="size-12 sm:size-14"
										/>
										<div class="min-w-0 flex-1">
											<a
												href={resolveAppPath(post.href)}
												dir="auto"
												class="block truncate rounded-sm text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring"
											>
												{truncate(post.content, 140)}
											</a>
											{#if post.clientNames.length}
												<span
													class="mt-0.5 block truncate text-xs font-medium text-muted-foreground"
													data-testid="publication-row-client">{post.clientNames.join(', ')}</span
												>
											{/if}
											<!-- The status sits under the text at every width; phones have no room for the trailing columns, so time, thread size and accounts join it there. -->
											<div
												class="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
												data-testid="publication-row-meta"
											>
												<OverviewStatusBadge status={post.overview} />
												<time
													datetime={publicationActivityOccurrence(post)}
													class="min-w-0 truncate sm:hidden"
												>
													{formatDateTime(publicationActivityOccurrence(post))}
												</time>
												{#if post.isThread}
													<span class="shrink-0 sm:hidden">{postCountLabel(post.postCount)}</span>
												{/if}
												{@render destinationMarks(post, accountDestinations, 'meta')}
											</div>
										</div>
										{#if post.isThread}
											<span class="hidden shrink-0 text-xs text-muted-foreground sm:inline">
												{postCountLabel(post.postCount)}
											</span>
										{/if}
										{@render destinationMarks(post, accountDestinations)}
										<time
											datetime={publicationActivityOccurrence(post)}
											class="hidden shrink-0 text-end text-xs text-muted-foreground tabular-nums sm:inline-block sm:w-32"
										>
											{formatDateTime(publicationActivityOccurrence(post))}
										</time>
										{#if !draftChip}
											<Button
												variant="ghost"
												size="icon-sm"
												class="shrink-0 [@media(pointer:coarse)]:size-11"
												onclick={() => goto(resolveAppPath(post.href))}
												aria-label={!canEditPosts ||
												post.status === 'published' ||
												post.status === 'publishing'
													? m.activity_view_post({ title: truncate(postActionTitle(post), 40) })
													: m.activity_edit_post({ title: truncate(postActionTitle(post), 40) })}
											>
												{#if !canEditPosts || post.status === 'published' || post.status === 'publishing'}
													<ThemeIcon role="eye" class="size-4" />
												{:else}
													<ThemeIcon role="edit" class="size-4" />
												{/if}
											</Button>
										{/if}
										<ObjectActionsMenu
											label={m.publication_menu_actions_for({
												title: truncate(postActionTitle(post), 40)
											})}
											entries={postMenuEntries(post)}
											class="shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:opacity-100"
										/>
									</div>
									{@render deliveryDetails(post, accountDestinations)}
								{/if}
							</article>
						{/snippet}
					</ContextMenu.Trigger>
					<ContextMenu.Content class="min-w-52">
						<ObjectMenuEntries kind="context" entries={postMenuEntries(post)} />
					</ContextMenu.Content>
				</ContextMenu.Root>
			{/each}
		</div>
	{/if}
{/snippet}

<svelte:head>
	<title>{m.common_posts()} — {appBranding.profile.display_name}</title>
</svelte:head>

<div class="flex min-w-0 flex-1 flex-col">
	<PageContainer
		title={m.common_posts()}
		headerActionLayout={selecting ? 'responsive' : 'inline'}
		loading={initialLoading}
		loadingLayout={inventoryView === 'grid' ? 'grid' : 'list'}
		loadingMessage={offlinePaused ? m.app_offline_title() : m.common_loading()}
	>
		{#snippet navigation()}
			<div class="flex flex-col gap-3">
				<ClientMemoryBanner
					names={selectedGroups.map((group) => group.name)}
					restored={clientsRestored}
					onshowall={() => {
						clientIds = [];
						rememberClients([]);
					}}
				/>
				<div class="flex w-full flex-wrap items-end gap-2 sm:gap-3">
					<PublicationViewSwitch view={inventoryView} />
					<ListSearch
						bind:value={searchQuery}
						label={m.common_search_posts()}
						onclear={() => (searchQuery = '')}
						clearLabel={m.posts_clear_search()}
						class="min-w-0 flex-1 sm:max-w-72"
					/>
					<OverviewFilters
						clients={clientGroups.map((group) => ({ value: group.id, label: group.name }))}
						bind:clientIds
						recentClientIds={clientMemory.recentIds}
						onclientschange={rememberClients}
						{channels}
						bind:channel
						onclear={clearDestinationFilters}
					/>
				</div>
				<div
					class="-mx-1 no-scrollbar flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible"
					role="group"
					aria-label={m.settings_team_filter_status()}
					data-testid="overview-status-chips"
				>
					{#each ['all', ...overviewStatuses] as const as chip (chip)}
						{@const count = chip === 'all' ? totalCount : statusCounts?.[chip]}
						<button
							type="button"
							aria-pressed={activeChip === chip}
							data-chip={chip}
							class={[
								'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[10px] border-2 bg-card px-3 text-[13px] font-bold transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9',
								activeChip === chip ? 'border-primary bg-primary/10' : 'border-border'
							]}
							onclick={() => selectActivityChip(chip)}
						>
							{#if chip === 'all'}
								<span>{m.overview_chip_all()}</span>
							{:else}
								<OverviewStatusBadge status={chip} class="pointer-events-none" />
							{/if}
							<span class="text-muted-foreground tabular-nums" data-testid="overview-chip-count"
								>{count ?? '–'}</span
							>
						</button>
					{/each}
				</div>
			</div>
		{/snippet}
		{#snippet actions()}
			{#if activeChip === 'scheduled' && workspaceCtx.currentWorkspace?.role === 'admin'}<Button
					variant="ghost"
					size="sm"
					class="gap-1.5"
					href={resolve('settings') + '?tab=schedule#posting-schedule'}
				>
					<ThemeIcon role="calendar" class="size-4" /><span class="max-sm:sr-only"
						>{m.settings_posting_schedule()}</span
					>
				</Button>
			{/if}
			{#if workspaceCtx.currentWorkspace?.can_edit}
				{#if draftChip}
					<Button
						variant="ghost"
						size="sm"
						onclick={() => {
							selecting = !selecting;
							selectedIds = [];
						}}>{selecting ? m.common_cancel() : m.batch_select()}</Button
					>
					{#if selecting}<BatchScheduleDialog
							workspaceId={currentWorkspaceID}
							publicationIds={selectedIds}
						/>{#if workspaceCtx.currentWorkspace.client_reviews_enabled}<BatchReviewDialog
								workspaceId={currentWorkspaceID}
								posts={reviewPosts}
								skipped={reviewPosts.length < selectedDrafts.length}
								onRemove={(id) => (selectedIds = selectedIds.filter((selected) => selected !== id))}
								onSent={() => {
									selectedIds = [];
									selecting = false;
								}}
							/>{/if}{/if}
				{/if}
			{/if}
		{/snippet}

		{#if visibleError}
			<InlineNotice
				tone={currentViewLoaded && !error ? 'warning' : 'error'}
				message={visibleError}
				onDismiss={() => {
					error = '';
					queryError = '';
				}}
				dismissLabel={m.common_dismiss()}
			>
				{#snippet actions()}
					<Button variant="outline" size="sm" onclick={() => loadData()}
						>{m.common_refresh()}</Button
					>
				{/snippet}
			</InlineNotice>
		{/if}
		{#if successMessage}
			<InlineNotice
				tone="success"
				message={successMessage}
				onDismiss={() => (successMessage = '')}
				dismissLabel={m.common_dismiss()}
			/>
		{/if}
		{@const visibleResultsCount = publicationsInfinite.hasNextPage
			? publicationPage.total
			: activePosts.length}
		{#if currentViewLoaded && activePosts.length > 0 && (searchTerm || publicationsInfinite.hasNextPage)}
			<div class="mb-3 flex items-center justify-between gap-3">
				<div class="min-w-0">
					<p class="mt-0.5 text-xs text-muted-foreground">
						{searchQuery
							? m.common_results_for({ count: visibleResultsCount, query: searchQuery })
							: m.posts_results_count({ shown: activePosts.length, total: visibleResultsCount })}
					</p>
				</div>
			</div>
		{/if}
		{#if currentViewLoaded}
			{#if activeChip === 'failed'}
				{#if failureGroups.length > 0}
					<div class="mb-6 space-y-3" role="group" aria-label={m.activity_recovery_queue()}>
						{#each failureGroups as group (group.key)}
							<div
								class="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4 sm:flex-row sm:items-center"
							>
								<div class="min-w-0 flex-1">
									<p class="font-medium">{group.label}</p>
									<p class="mt-1 text-sm text-muted-foreground">
										{group.postIDs.size === 1
											? m.activity_recovery_affected_one()
											: m.activity_recovery_affected({ count: group.postIDs.size })}
										{#if group.sampleDestination.error_message}
											· {group.sampleDestination.error_message}
										{/if}
									</p>
								</div>
								<Button
									variant="outline"
									size="sm"
									onclick={() => runGroupAction(group)}
									disabled={retryingGroup === group.key}
								>
									{destinationActionLabel(group.sampleDestination)}
								</Button>
							</div>
						{/each}
					</div>
				{/if}
				{@render postList(failedPosts, m.activity_empty_failed_title())}
				{#if failedJobs.length > 0}
					<Disclosure
						summary={m.activity_technical_details({ count: failedJobsPage.total })}
						class="mt-6 border-t pt-4"
						summaryClass="text-xs font-normal text-muted-foreground hover:text-foreground"
					>
						<p class="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground">
							{m.activity_technical_details_description()}
						</p>
						<div class="mt-3 divide-y rounded-md bg-muted/35 px-4">
							{#each failedJobs as job (job.id)}
								<div class="flex items-start justify-between gap-4 py-3 text-sm">
									<div>
										<p class="font-medium">{job.type.replaceAll('_', ' ')}</p>
										<p class="mt-1 text-xs text-destructive">
											{job.last_error || m.activity_delivery_failed()}
										</p>
									</div>
									{#if failedJobHref(job)}
										<Button
											variant="ghost"
											size="sm"
											onclick={() => goto(resolveAppPath(failedJobHref(job)))}
											>{m.common_open_post()}</Button
										>
									{/if}
								</div>
							{/each}
						</div>
						<div class="flex min-h-10 items-center justify-between gap-3 py-3">
							<span class="text-xs text-muted-foreground tabular-nums" aria-live="polite">
								{failedJobs.length} / {failedJobsPage.total}
							</span>
							{#if failedJobsInfinite.hasNextPage}
								<Button
									variant="outline"
									size="sm"
									disabled={loading || failedJobsInfinite.isFetchingNextPage}
									onclick={loadMoreFailedJobs}
								>
									{#if failedJobsInfinite.isFetchingNextPage}
										<ThemeIcon
											role="refresh"
											class="me-1.5 size-3.5 animate-spin motion-reduce:animate-none"
										/>
									{/if}
									{m.activity_load_more_jobs({
										count: Math.min(jobPageSize, failedJobsPage.total - failedJobs.length)
									})}
								</Button>
							{/if}
						</div>
					</Disclosure>
				{/if}
			{:else}
				{@render postList(activePosts, emptyTitleFor(activeChip))}
			{/if}
			{#if publicationsInfinite.hasNextPage}
				<div class="mt-6 flex min-h-10 items-center justify-between gap-3 border-t pt-4">
					<span class="text-xs text-muted-foreground tabular-nums" aria-live="polite">
						{m.posts_results_count({ shown: posts.length, total: publicationPage.total })}
					</span>
					<Button
						variant="outline"
						size="sm"
						disabled={loading || publicationsInfinite.isFetchingNextPage}
						onclick={loadMorePublicationHistory}
					>
						{#if publicationsInfinite.isFetchingNextPage}
							<ThemeIcon
								role="refresh"
								class="me-1.5 size-3.5 animate-spin motion-reduce:animate-none"
							/>
						{/if}
						{m.common_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</PageContainer>
</div>

<PlanDraftDialog bind:open={planDialogOpen} draft={draftToPlan} timeZone={planTimeZone} />

<DestructiveConfirmDialog
	bind:open={deleteDialogOpen}
	title={deleteTargetKind === 'remove'
		? m.common_remove_from_openpost()
		: m.day_posts_delete_confirm()}
	description={deleteTargetKind === 'remove'
		? m.publication_remove_description()
		: m.day_posts_delete_body()}
	confirmLabel={deleteTargetKind === 'remove' ? m.common_remove_from_openpost() : undefined}
	onConfirm={deletePost}
/>

{#if repeatTarget && canEditPosts && repeatTarget.workspace_id === workspaceCtx.currentWorkspace?.id}
	<RepeatPostDialog
		post={repeatTarget}
		onclose={() => {
			repeatTarget = null;
		}}
	/>
{/if}

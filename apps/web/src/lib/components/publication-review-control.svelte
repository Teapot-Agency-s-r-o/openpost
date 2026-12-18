<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { createQuery } from '@tanstack/svelte-query';
	import {
		publicationReviewsQueryOptions,
		publicationReviewKeys,
		workspaceTeamQueryOptions,
		workspaceAccountsQueryOptions,
		type Publication
	} from '@openpost/query-catalog';
	import { publicationReviewQueryAPI } from '#lib/query/publication-reviews.ts';
	import Disclosure from '#lib/components/disclosure.svelte';
	import { workspaceSettingsQueryAPI } from '#lib/query/workspace-settings.ts';
	import { queryAPI } from '#lib/query/api.ts';
	import { queryClient } from '#lib/query/client.ts';
	import {
		captureQueryMutationSession,
		queryMutationSessionIsCurrent
	} from '#lib/query/authorization-boundary.ts';
	import { client } from '#lib/api/client.ts';
	import { auth } from '#lib/stores/auth.ts';
	import { isConfinedApprover } from '#lib/app-navigation.ts';
	import { workspaceCtx } from '#lib/stores/workspace.svelte.ts';
	import { ui } from '#lib/stores/ui.svelte.ts';
	import * as Dialog from '@openpost/ui/components/dialog';
	import RejectPublicationReview from '#lib/components/reject-publication-review.svelte';
	import { Button } from '@openpost/ui/components/button';
	import { Textarea } from '@openpost/ui/components/textarea';
	import { dismissToast, showCustomToast } from '#lib/toast.ts';
	import ReviewSentToast from './review-sent-toast.svelte';
	import { resolveAppPath } from '#lib/app-path.ts';
	import { reviewSentLink } from './compose/review-sent-link';
	import AppSelect from './app-select.svelte';
	import InlineNotice from './inline-notice.svelte';
	import PublicationReviewPreview from './publication-review-preview.svelte';
	import { m } from '#lib/paraglide/messages.js';
	let {
		workspaceId,
		publicationId = '',
		reviewState = '',
		prepare,
		canUsePrepared,
		toolbar = false,
		disabled = false,
		onChanged,
		openRequest = $bindable(false)
	}: {
		workspaceId: string;
		publicationId?: string;
		reviewState?: string;
		prepare?: () => Promise<Publication>;
		canUsePrepared?: () => boolean;
		toolbar?: boolean;
		disabled?: boolean;
		onChanged: (post: Publication) => void | Promise<void>;
		/** Set to true to open the review dialog; the control resets it once handled. */
		openRequest?: boolean;
	} = $props();
	let open = $state(false),
		busy = $state(false),
		error = $state(''),
		reviewerId = $state(''),
		feedback = $state('');
	let post = $state.raw<Publication>();
	const workspace = $derived(workspaceCtx.workspaces.find((item) => item.id === workspaceId));
	const canReadWorkspace = $derived(Boolean(workspace) && !isConfinedApprover(workspace));
	const canEdit = $derived(
		Boolean(workspaceCtx.currentWorkspace?.id === workspaceId && workspace?.can_edit)
	);
	const team = createQuery(() => ({
		...workspaceTeamQueryOptions(workspaceSettingsQueryAPI, workspaceId),
		enabled: canEdit
	}));
	const accounts = createQuery(() => ({
		...workspaceAccountsQueryOptions(queryAPI, workspaceId),
		enabled: open && canReadWorkspace
	}));
	const reviews = createQuery(() => ({
		...publicationReviewsQueryOptions(
			publicationReviewQueryAPI,
			workspaceId,
			post?.id ?? publicationId
		),
		enabled: open && Boolean(post?.id ?? publicationId)
	}));
	const clients = $derived(
		(team.data?.members ?? []).filter(
			(member) => member.role === 'approver' && member.status === 'active'
		)
	);
	// With exactly one client there is nothing to choose, so the dialog starts on that client.
	const chosenReviewer = $derived(reviewerId || (clients.length === 1 ? clients[0].user_id : ''));
	const latest = $derived(reviews.data?.[0]);
	// Sending a draft needs only the client; there is no message to write.
	const sendIntent = $derived(canEdit && (!reviewState || reviewState === 'changes_requested'));
	const canDecide = $derived(
		latest?.current &&
			!latest.decision &&
			latest.reviewer_id === $auth.user?.id &&
			post?.review_state === 'pending'
	);
	let destroyed = false;
	onDestroy(() => {
		destroyed = true;
	});
	function scope() {
		const session = captureQueryMutationSession(),
			workspace = workspaceId,
			id = publicationId;
		return () =>
			!destroyed &&
			workspace === workspaceId &&
			(!id || id === publicationId) &&
			queryMutationSessionIsCurrent(session);
	}
	async function show() {
		if (busy) return;
		post = undefined;
		const current = scope();
		busy = true;
		error = '';
		open = true;
		try {
			const next = prepare
				? await prepare()
				: await queryAPI.getPublication(workspaceId, publicationId, new AbortController().signal);
			if (current()) post = next;
		} catch (cause) {
			if (current()) error = cause instanceof Error ? cause.message : m.review_failed();
		} finally {
			if (current()) busy = false;
		}
	}
	async function reconcile(id: string, current: () => boolean) {
		const next = await queryAPI.getPublication(workspaceId, id, new AbortController().signal);
		if (!current()) return;
		post = next;
		await onChanged(next);
		ui.invalidatePublications(
			{ workspaceId, scopes: ['activity', 'calendar', 'drafts'] },
			{ immediate: true }
		);
		await queryClient.invalidateQueries({ queryKey: publicationReviewKeys.list(workspaceId, id) });
	}
	async function send() {
		if (!post || busy || !chosenReviewer) return;
		if (canUsePrepared && !canUsePrepared()) {
			error = m.compose_review_draft_changed();
			return;
		}
		const target = post,
			current = scope();
		busy = true;
		error = '';
		try {
			const result = await client.POST('/publications/{id}/reviews', {
				params: { path: { id: target.id } },
				body: { expected_revision: target.revision, reviewer_id: chosenReviewer, note: '' }
			});
			if (result.error) throw new Error(result.error.detail || m.review_failed());
			const sentTo = clients.find((member) => member.user_id === chosenReviewer);
			await reconcile(target.id, current);
			open = false;
			announceSent(target, sentTo?.display_name?.trim() ?? '');
		} catch (cause) {
			if (current()) error = cause instanceof Error ? cause.message : m.review_failed();
		} finally {
			if (current()) busy = false;
		}
	}
	// A client is named by display name, never by email address or id.
	function clientLabel(member?: { user_id: string; display_name?: string | null }) {
		const name = member?.display_name?.trim();
		if (name) return name;
		const index = clients.findIndex((candidate) => candidate.user_id === member?.user_id);
		return index < 0 ? '' : m.review_send_client_fallback({ number: index + 1 });
	}
	// Tells the sender the post went out and where to find it: its day in the calendar, or the
	// posts waiting for approval when it has no date yet. It stays long enough to read.
	function announceSent(target: Publication, clientName: string) {
		const { href, dated } = reviewSentLink(target, workspaceCtx.settings.timezone || 'UTC');
		const group = workspaceCtx.currentWorkspace?.name?.trim() ?? '';
		const description = clientName
			? group
				? m.review_send_success_client_group({ name: clientName, group })
				: m.review_send_success_client({ name: clientName })
			: m.review_send_success_generic();
		// Earlier notices such as "Draft saved" would stack behind this one.
		dismissToast();
		showCustomToast(
			ReviewSentToast,
			{
				toastId: `review-sent-${target.id}`,
				title: m.review_send_success_title(),
				description,
				actionLabel: dated ? m.review_send_show_calendar() : m.review_send_show_posts(),
				onAction: () => void goto(resolveAppPath(href))
			},
			{ duration: 10_000 }
		);
	}
	async function decide(decision: 'approved' | 'changes_requested' | 'rejected') {
		if (!post || !latest || !canDecide || busy) return;
		const target = post,
			request = latest,
			current = scope();
		busy = true;
		error = '';
		try {
			const result = await client.PUT('/publications/{id}/reviews/{review_id}', {
				params: { path: { id: target.id, review_id: request.id } },
				body: { expected_epoch: request.epoch, decision, feedback }
			});
			if (result.error) throw new Error(result.error.detail || m.review_failed());
			await reconcile(target.id, current);
		} catch (cause) {
			if (current()) error = cause instanceof Error ? cause.message : m.review_failed();
		} finally {
			if (current()) busy = false;
		}
	}
	$effect(() => {
		if (!openRequest) return;
		openRequest = false;
		void show();
	});
	function stateLabel(state: string) {
		return state === 'approved'
			? m.review_approved()
			: state === 'pending'
				? m.review_pending()
				: state === 'rejected'
					? m.review_rejected()
					: state === 'changes_requested'
						? m.review_changes_requested()
						: m.review_needs_review();
	}
</script>

{#if reviewState || (canEdit && workspaceCtx.currentWorkspace?.client_reviews_enabled && clients.length)}
	<Button
		type="button"
		variant="outline"
		size="sm"
		style="--dither-button-opacity: 0"
		class={toolbar
			? 'min-h-11 max-md:px-2 max-md:text-xs max-md:leading-tight max-md:whitespace-normal md:min-h-8 [@media(pointer:coarse)]:min-h-11'
			: undefined}
		{disabled}
		onclick={() => void show()}
	>
		{toolbar
			? m.compose_send_for_approval()
			: reviewState
				? stateLabel(reviewState)
				: m.review_send()}
	</Button>
	{#if toolbar && reviewState}
		<span class="sr-only" role="status">{stateLabel(reviewState)}</span>
	{/if}
{/if}
<Dialog.Root bind:open>
	<Dialog.Content
		class="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-2xl"
		style="--dither-button-opacity: 0"
	>
		<Dialog.Header
			><Dialog.Title
				>{sendIntent ? m.compose_send_for_approval() : m.common_client_review()}</Dialog.Title
			><Dialog.Description
				>{sendIntent ? m.review_send_description() : m.review_description()}</Dialog.Description
			></Dialog.Header
		>
		<div class="min-h-0 space-y-5 overflow-y-auto">
			{#if error || reviews.error}<InlineNotice
					tone="error"
					message={error || m.review_failed()}
				/><Button
					variant="outline"
					onclick={() => {
						void show();
						void reviews.refetch();
					}}
					disabled={busy}>{m.common_retry()}</Button
				>{/if}
			{#if busy && !post}<p role="status">{m.common_loading()}</p>{/if}
			{#if post}
				{#if post.review_state}<p class="font-medium" role="status">
						{stateLabel(post.review_state)}
					</p>{/if}
				{#if latest}
					{#if latest.note}<p class="text-sm whitespace-pre-wrap">{latest.note}</p>{/if}
					{#if latest.feedback}<p class="text-sm whitespace-pre-wrap">{latest.feedback}</p>{/if}
				{/if}
				{#if canDecide}
					<PublicationReviewPreview
						publication={latest!.snapshot}
						accounts={canReadWorkspace ? (accounts.data ?? []) : []}
					/>
					<label class="grid gap-2 text-sm"
						>{m.review_feedback()}<Textarea
							bind:value={feedback}
							maxlength={4000}
							disabled={busy}
						/></label
					>
					<div class="flex flex-wrap gap-2" style="--dither-button-opacity: 0">
						<Button
							onclick={() => void decide('approved')}
							disabled={busy ||
								(canReadWorkspace && (accounts.isPending || Boolean(accounts.error)))}
							>{m.review_approve()}</Button
						><Button
							variant="outline"
							onclick={() => void decide('changes_requested')}
							disabled={busy || !feedback.trim()}>{m.review_request_changes()}</Button
						>
						<RejectPublicationReview disabled={busy} onReject={() => void decide('rejected')} />
					</div>
				{:else if canEdit && workspaceCtx.currentWorkspace?.client_reviews_enabled && post.status === 'draft' && post.review_state !== 'rejected'}
					<p class="text-sm font-medium">{m.review_send_to()}</p>
					<AppSelect
						value={chosenReviewer}
						options={clients.map((member) => ({
							value: member.user_id,
							label: clientLabel(member)
						}))}
						onValueChange={(value) => (reviewerId = value)}
						ariaLabel={m.review_client()}
						placeholder={m.review_client()}
						disabled={busy}
					/>
					<div class="flex flex-wrap justify-end gap-2">
						<Button variant="outline" onclick={() => (open = false)} disabled={busy}
							>{m.common_cancel()}</Button
						>
						<Button
							onclick={() => void send()}
							disabled={busy || !chosenReviewer || Boolean(error)}
							data-testid="review-send-confirm">{m.compose_send_for_approval()}</Button
						>
					</div>
				{:else if canEdit && post.status === 'scheduled'}<p class="text-sm">
						{m.review_cancel_schedule()}
					</p>{/if}
				{#if (reviews.data?.length ?? 0) > 0}<Disclosure summary={m.review_history()}>
						<div class="mt-3 grid gap-4">
							{#each reviews.data ?? [] as review (review.id)}<article
									class="space-y-2 border-t pt-3"
								>
									<p class="text-sm">
										{new Date(review.created_at).toLocaleString()} · {review.decision
											? stateLabel(review.decision)
											: m.review_pending()}
									</p>
									{#if !review.current}<p class="text-xs text-muted-foreground">
											{m.review_previous_version()}
										</p>{/if}
									<p class="text-sm whitespace-pre-wrap">{review.feedback || review.note}</p>
									<Disclosure summary={m.review_submitted_version()}>
										<PublicationReviewPreview
											publication={review.snapshot}
											accounts={accounts.data ?? []}
										/>
									</Disclosure>
								</article>{/each}
						</div>
					</Disclosure>{/if}
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>

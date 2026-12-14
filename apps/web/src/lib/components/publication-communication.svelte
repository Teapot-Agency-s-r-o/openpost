<script lang="ts">
	import { createQuery } from '@tanstack/svelte-query';
	import {
		publicationMessageKeys,
		publicationMessagesQueryOptions,
		type PublicationMessageChannel
	} from '@openpost/query-catalog';
	import { publicationMessageQueryAPI } from '#lib/query/publication-messages.ts';
	import { queryClient } from '#lib/query/client.ts';
	import { client } from '#lib/api/client.ts';
	import { getLocaleTag } from '#lib/i18n.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Tabs, TabsList, TabsTrigger } from '#lib/components/ui/tabs/index.ts';
	import InlineNotice from './inline-notice.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let {
		workspaceId,
		publicationId = '',
		clientOnly = false,
		class: className = ''
	}: {
		workspaceId: string;
		/** Empty while the post is not saved yet. */
		publicationId?: string;
		/** The client's own view: the client thread only, no internal notes. */
		clientOnly?: boolean;
		class?: string;
	} = $props();

	let channel = $state<PublicationMessageChannel>('client');
	let texts = $state<Record<PublicationMessageChannel, string>>({ internal: '', client: '' });
	let busy = $state(false);
	let error = $state('');
	const active = $derived<PublicationMessageChannel>(clientOnly ? 'client' : channel);
	const thread = createQuery(() =>
		publicationMessagesQueryOptions(publicationMessageQueryAPI, workspaceId, publicationId, active)
	);
	const messages = $derived(thread.data ?? []);
	const placeholder = $derived(
		clientOnly
			? m.engagement_reply_placeholder()
			: active === 'client'
				? m.comm_placeholder_client()
				: m.comm_placeholder_internal()
	);
	const hint = $derived(
		clientOnly
			? m.comm_hint_approver()
			: active === 'client'
				? m.comm_hint_client()
				: m.comm_hint_internal()
	);

	function stamp(value: string) {
		return new Intl.DateTimeFormat(getLocaleTag(), {
			day: 'numeric',
			month: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(new Date(value));
	}
	function initials(name: string) {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		return (
			(parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')
		).toUpperCase();
	}

	async function send() {
		const body = texts[active].trim();
		if (!body || busy || !publicationId) return;
		const target = active;
		busy = true;
		error = '';
		try {
			const result = await client.POST('/publications/{id}/messages', {
				params: { path: { id: publicationId } },
				body: { channel: target, body }
			});
			if (result.error) throw new Error(result.error.detail || m.comm_send_failed());
			texts[target] = '';
			await queryClient.invalidateQueries({
				queryKey: publicationMessageKeys.list(workspaceId, publicationId, target)
			});
		} catch (cause) {
			error = cause instanceof Error ? cause.message : m.comm_send_failed();
		} finally {
			busy = false;
		}
	}
</script>

<section class={['grid gap-3', className]} data-testid="publication-communication">
	{#if !clientOnly}
		<Tabs
			value={channel}
			onValueChange={(value) => {
				channel = value === 'internal' ? 'internal' : 'client';
				error = '';
			}}
		>
			<TabsList class="w-full" aria-label={m.comm_title()}>
				<TabsTrigger
					value="internal"
					class="min-h-11 flex-1 md:min-h-8"
					data-testid="comm-tab-internal">{m.comm_tab_internal()}</TabsTrigger
				>
				<TabsTrigger value="client" class="min-h-11 flex-1 md:min-h-8" data-testid="comm-tab-client"
					>{m.overview_client()}</TabsTrigger
				>
			</TabsList>
		</Tabs>
	{/if}
	<p class="rounded-lg bg-muted/60 p-2.5 text-xs text-muted-foreground" data-testid="comm-hint">
		{hint}
	</p>
	{#if !publicationId}
		<p class="text-sm text-muted-foreground" data-testid="comm-unsaved">{m.comm_unsaved()}</p>
	{:else}
		{#if thread.error}
			<InlineNotice
				tone="error"
				message={thread.error instanceof Error ? thread.error.message : m.comm_load_failed()}
			/>
		{/if}
		<ul class="grid gap-3" aria-live="polite" data-testid="comm-messages">
			{#each messages as message (message.id)}
				<li class="flex gap-2.5" data-from-client={message.from_client}>
					<span
						class="flex size-7 shrink-0 items-center justify-center rounded-full border bg-muted text-[11px] font-semibold"
						aria-hidden="true">{initials(message.author_name)}</span
					>
					<div class="min-w-0">
						<p class="text-xs text-muted-foreground">
							<span class="font-medium text-foreground">{message.author_name || '—'}</span>
							{#if message.from_client}({m.comm_client_suffix()}){/if}
							· {stamp(message.created_at)}
						</p>
						<p class="text-sm break-words whitespace-pre-wrap">{message.body}</p>
					</div>
				</li>
			{:else}
				{#if !thread.isPending && !thread.error}
					<li class="text-sm text-muted-foreground">{m.comm_empty()}</li>
				{/if}
			{/each}
		</ul>
		{#if error}<InlineNotice tone="error" message={error} />{/if}
		<form
			class="grid gap-2"
			onsubmit={(event) => {
				event.preventDefault();
				void send();
			}}
		>
			<Textarea
				bind:value={texts[active]}
				maxlength={4000}
				class="min-h-16"
				aria-label={placeholder}
				{placeholder}
				disabled={busy}
				data-testid="comm-input"
			/>
			<Button
				type="submit"
				class="min-h-11 justify-self-end md:min-h-9"
				disabled={busy || !texts[active].trim()}
				data-testid="comm-send">{m.messages_send()}</Button
			>
		</form>
	{/if}
</section>

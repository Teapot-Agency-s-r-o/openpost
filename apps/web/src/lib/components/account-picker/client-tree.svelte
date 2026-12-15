<script lang="ts">
	import * as Avatar from '@openpost/ui/components/avatar';
	import { Button } from '@openpost/ui/components/button';
	import { Checkbox } from '@openpost/ui/components/checkbox';
	import { Input } from '@openpost/ui/components/input';
	import SocialAccountAvatar from '#lib/components/social-account-avatar.svelte';
	import { ThemeIcon } from '@openpost/ui/themes/icons/index';
	import { getPlatformName } from '#lib/utils.ts';
	import { monogramFor } from '@openpost/ui/components/avatar/monogram.js';
	import { m } from '#lib/paraglide/messages.js';
	import AccountPickerSelectAll from './select-all.svelte';
	import { matchesAccountSearch } from './search';
	import {
		atClientsLabel,
		channelsLabel,
		highlightParts,
		ofChannelsLabel,
		selectionState,
		type TreeAccount,
		type TreeClient
	} from './client-tree';

	/**
	 * Composer destination picker: a client is a row, its channels sit indented
	 * below. Checking the client row checks every channel; a partial choice shows
	 * the mixed (dash) state. The owner decides what a toggle does to the
	 * selection; this view only reports intent.
	 */
	interface Props {
		clients: TreeClient[];
		/** Channels that belong to no client. */
		ungrouped?: TreeAccount[];
		selectedIds: string[];
		disabled?: boolean;
		loading?: boolean;
		search?: string;
		expandedIds: string[];
		accountIssues?: Record<string, string[]>;
		accountConstraints?: Record<string, string>;
		onToggleAccount: (account: TreeAccount) => void;
		onToggleClient: (client: TreeClient, state: 'none' | 'some' | 'all') => void;
		onToggleExpand: (clientId: string) => void;
		onClearSelection: () => void;
		/** Optional shortcut that checks every channel of every client. */
		onSelectAll?: () => void;
		onDone: () => void;
		/** Extra content below the footer (e.g. a manage link). */
		extra?: import('svelte').Snippet;
		/** Notices shown above the list (load errors). */
		notices?: import('svelte').Snippet;
	}

	let {
		clients,
		ungrouped = [],
		selectedIds,
		disabled = false,
		loading = false,
		search = $bindable(''),
		expandedIds,
		accountIssues = {},
		accountConstraints = {},
		onToggleAccount,
		onToggleClient,
		onToggleExpand,
		onClearSelection,
		onSelectAll,
		onDone,
		extra,
		notices
	}: Props = $props();

	const uid = $props.id();
	const selected = $derived(new Set(selectedIds));
	const query = $derived(search.trim());
	const searching = $derived(query.length > 0);

	function platformName(account: TreeAccount): string {
		return account.platformName ?? getPlatformName(account.platform);
	}

	function channelText(account: TreeAccount): string {
		return `${account.label} ${platformName(account)}`;
	}

	interface VisibleClient {
		client: TreeClient;
		members: TreeAccount[];
		nameMatches: boolean;
		firstChannelMatch: TreeAccount | null;
	}

	const visibleClients = $derived.by((): VisibleClient[] => {
		if (!searching) {
			return clients.map((client) => ({
				client,
				members: client.members,
				nameMatches: true,
				firstChannelMatch: null
			}));
		}
		return clients.flatMap((client) => {
			const nameMatches = matchesAccountSearch(client.name, query);
			const matching = client.members.filter((member) =>
				matchesAccountSearch(channelText(member), query)
			);
			if (!nameMatches && matching.length === 0) return [];
			return [
				{
					client,
					members: nameMatches ? client.members : matching,
					nameMatches,
					firstChannelMatch: nameMatches ? null : (matching[0] ?? null)
				}
			];
		});
	});
	const visibleUngrouped = $derived(
		searching
			? ungrouped.filter((account) => matchesAccountSearch(channelText(account), query))
			: ungrouped
	);

	const everyChannelId = $derived.by(() => {
		const everyone = new Set<string>();
		for (const client of clients) for (const member of client.members) everyone.add(member.id);
		for (const account of ungrouped) everyone.add(account.id);
		return everyone;
	});
	const selectedChannelCount = $derived(
		[...everyChannelId].filter((id) => selected.has(id)).length
	);
	const selectedClientCount = $derived(
		clients.filter((client) => client.members.some((member) => selected.has(member.id))).length
	);
	const nothingFound = $derived(
		searching && visibleClients.length === 0 && visibleUngrouped.length === 0
	);
</script>

{#snippet marked(text: string)}
	{#each highlightParts(text, searching ? query : '') as part, index (index)}
		{#if part.match}<mark class="rounded-sm bg-primary/20 px-px text-inherit">{part.text}</mark
			>{:else}{part.text}{/if}
	{/each}
{/snippet}

{#snippet channelRow(account: TreeAccount)}
	{@const issues = accountIssues[account.id] ?? []}
	{@const constraint = accountConstraints[account.id]}
	{@const issuesId = `${uid}-${account.id}-issues`}
	<label
		class="flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-md py-1 ps-2 pe-2 text-sm hover:bg-accent has-disabled:cursor-not-allowed has-disabled:opacity-50"
		data-testid="composer-account-row"
	>
		<Checkbox
			checked={selected.has(account.id)}
			{disabled}
			aria-label={`${account.label}, ${platformName(account)}`}
			aria-describedby={issues.length > 0 ? issuesId : undefined}
			onCheckedChange={() => onToggleAccount(account)}
		/>
		<SocialAccountAvatar
			name={account.label}
			platform={account.platform}
			avatarUrl={account.avatarUrl}
			size="sm"
		/>
		<span class="min-w-0 flex-1">
			<span class="block truncate font-medium"
				>{@render marked(platformName(account))}</span
			>
			<span class="block truncate text-xs text-muted-foreground"
				>{@render marked(account.label)}</span
			>
			{#if issues.length > 0}
				<ul
					id={issuesId}
					class="mt-0.5 space-y-0.5 text-xs leading-snug break-words text-destructive"
				>
					{#each issues as issue (issue)}<li>{issue}</li>{/each}
				</ul>
			{:else if constraint}
				<span class="mt-0.5 block text-xs leading-snug break-words text-muted-foreground"
					>{constraint}</span
				>
			{/if}
		</span>
	</label>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col" data-testid="client-tree">
	<div class="shrink-0 px-3 pb-2">
		<Input
			type="search"
			bind:value={search}
			aria-label={m.picker_tree_search_label()}
			placeholder={m.picker_tree_search()}
			data-testid="client-tree-search"
		/>
	</div>

	<div
		class="social-set-picker-body min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2"
	>
		{@render notices?.()}
		{#if loading}
			<p class="px-2 py-2 text-xs text-muted-foreground" role="status">{m.common_loading()}</p>
		{/if}
		{#if onSelectAll && !searching && everyChannelId.size > 1}
			<div class="border-b border-border/60 px-2">
				<AccountPickerSelectAll
					selectedCount={selectedChannelCount}
					totalCount={everyChannelId.size}
					{onSelectAll}
					onClearAll={onClearSelection}
					{disabled}
				/>
			</div>
		{/if}

		{#each visibleClients as { client, members, nameMatches, firstChannelMatch } (client.id)}
			{@const state = selectionState(client.members, selected)}
			{@const selectedCount = client.members.filter((member) => selected.has(member.id)).length}
			{@const expanded =
				client.members.length > 0 && (searching || expandedIds.includes(client.id))}
			{@const panelId = `${uid}-${client.id}`}
			<div
				class="border-b border-border/60 py-0.5 last:border-b-0"
				role="group"
				aria-label={client.name}
			>
				<div class="flex min-h-12 items-center gap-2.5 rounded-md ps-2 pe-1">
					<Checkbox
						checked={state === 'all'}
						indeterminate={state === 'some'}
						disabled={disabled || client.members.length === 0}
						aria-label={m.picker_tree_client_all({ client: client.name })}
						class="data-[state=indeterminate]:border-navigation-active data-[state=indeterminate]:bg-navigation-active data-[state=indeterminate]:text-navigation-active-foreground"
						onCheckedChange={() => onToggleClient(client, state)}
						data-testid="client-tree-client-checkbox"
					/>
					<button
						type="button"
						class="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md text-start hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none disabled:opacity-60"
						aria-expanded={client.members.length > 0 ? expanded : undefined}
						aria-controls={client.members.length > 0 ? panelId : undefined}
						aria-label={m.compose_group_channels({ group: client.name })}
						disabled={client.members.length === 0}
						onclick={() => onToggleExpand(client.id)}
					>
						<Avatar.Root size="default" class="shrink-0">
							<Avatar.Fallback>{monogramFor(client.name, '')}</Avatar.Fallback>
						</Avatar.Root>
						<span class="min-w-0 flex-1">
							<span class="flex min-w-0 items-center gap-1.5">
								<span class="truncate text-sm font-semibold">{@render marked(client.name)}</span>
								{#if client.isDefault}
									<span
										class="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
										>{m.social_set_default()}</span
									>
								{/if}
							</span>
							<span class="block truncate text-xs text-muted-foreground tabular-nums">
								{#if client.members.length === 0}
									{m.picker_tree_no_channels()}
								{:else if !nameMatches && firstChannelMatch}
									{m.picker_tree_found_in_channel({ channel: firstChannelMatch.label })}
								{:else if selectedCount === 0}
									{m.picker_tree_none_selected({ channels: channelsLabel(client.members.length) })}
								{:else}
									{ofChannelsLabel(selectedCount, client.members.length)}
								{/if}
							</span>
						</span>
						{#if client.members.length > 0}
							<ThemeIcon
								role={expanded ? 'chevron-up' : 'chevron-down'}
								class="me-2 size-4 shrink-0 text-muted-foreground"
							/>
						{/if}
					</button>
				</div>
				{#if expanded}
					<div id={panelId} class="ms-5 border-s ps-1" data-testid="client-tree-channels">
						{#each members as account (account.id)}
							{@render channelRow(account)}
						{/each}
					</div>
				{/if}
			</div>
		{/each}

		{#if visibleUngrouped.length > 0}
			<div class="py-1" role="group" aria-label={m.picker_tree_ungrouped()}>
				<p class="px-2 pt-1 pb-0.5 text-xs font-medium text-muted-foreground">
					{m.picker_tree_ungrouped()}
				</p>
				{#each visibleUngrouped as account (account.id)}
					{@render channelRow(account)}
				{/each}
			</div>
		{/if}

		{#if nothingFound}
			<p class="px-2 py-3 text-sm text-muted-foreground" role="status">
				{m.account_picker_no_matches()}
			</p>
		{/if}
	</div>

	<div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5">
		<p
			class="min-w-0 text-xs text-muted-foreground"
			role="status"
			data-testid="client-tree-summary"
		>
			{#if searching}
				{m.picker_tree_found_clients({ found: visibleClients.length, total: clients.length })}
			{:else if selectedChannelCount === 0}
				{m.picker_tree_nothing_selected()}
			{:else}
				<b class="font-semibold text-foreground">{channelsLabel(selectedChannelCount)}</b>
				{#if selectedClientCount > 0}{atClientsLabel(selectedClientCount)}{/if}
			{/if}
		</p>
		<div class="flex shrink-0 items-center gap-2">
			{#if searching}
				<Button type="button" variant="outline" size="sm" onclick={() => (search = '')}
					>{m.posts_clear_search()}</Button
				>
			{:else}
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={disabled || selectedChannelCount === 0}
					onclick={onClearSelection}>{m.picker_tree_clear_selection()}</Button
				>
			{/if}
			<Button type="button" size="sm" onclick={onDone}>{m.common_done()}</Button>
		</div>
	</div>
	{@render extra?.()}
</div>

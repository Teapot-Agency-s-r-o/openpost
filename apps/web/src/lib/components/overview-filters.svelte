<script lang="ts" module>
	export interface OverviewFilterOption {
		value: string;
		label: string;
	}
</script>

<script lang="ts">
	import AppSelect from '#lib/components/app-select.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Checkbox } from '#lib/components/ui/checkbox/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { ThemeIcon } from '#lib/themes/icons/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import {
		overviewStatuses,
		overviewStatusLabel,
		type OverviewStatus
	} from '#lib/publications/overview-status.ts';

	interface Props {
		/** Clients to choose from; an empty selection means all of them. */
		clients: OverviewFilterOption[];
		clientIds: string[];
		channels: OverviewFilterOption[];
		channel: string;
		/** Offer the status filter. The list uses status chips instead. */
		showStatus?: boolean;
		status?: OverviewStatus | 'all';
		/** More single-purpose filters of the page, shown only inside the phone sheet. */
		extra?: Snippet;
		/** Statuses offered by the status filter; defaults to all of them. */
		statusOptions?: readonly OverviewStatus[];
		/** Clients worked with lately, newest first; listed right after "all clients". */
		recentClientIds?: string[];
		/** Called when the person picks clients here, to remember the choice. */
		onclientschange?: (clientIds: string[]) => void;
		/** Count of active filters the page keeps outside this component. */
		extraActiveCount?: number;
		onclear: () => void;
		class?: string;
	}

	let {
		clients,
		clientIds = $bindable(),
		channels,
		channel = $bindable(),
		showStatus = false,
		status = $bindable('all'),
		extra,
		statusOptions = overviewStatuses,
		extraActiveCount = 0,
		recentClientIds = [],
		onclientschange,
		onclear,
		class: className
	}: Props = $props();

	let sheetOpen = $state(false);
	const active = $derived(
		clientIds.length > 0 || channel !== 'all' || (showStatus && status !== 'all')
	);
	const activeCount = $derived(
		(clientIds.length > 0 ? 1 : 0) +
			(channel !== 'all' ? 1 : 0) +
			(showStatus && status !== 'all' ? 1 : 0) +
			extraActiveCount
	);
	const selectedClients = $derived(clients.filter((client) => clientIds.includes(client.value)));
	const clientSummary = $derived(
		selectedClients.length === 0
			? m.overview_all_clients()
			: selectedClients.length <= 2
				? selectedClients.map((client) => client.label).join(', ')
				: m.overview_clients_count({ count: selectedClients.length })
	);

	const recentClients = $derived(
		recentClientIds.flatMap((id) => clients.filter((client) => client.value === id))
	);
	const otherClients = $derived(
		clients.filter((client) => !recentClients.some((recent) => recent.value === client.value))
	);

	function setClients(next: string[]) {
		clientIds = next;
		onclientschange?.(next);
	}

	function toggleClient(id: string, checked: boolean) {
		setClients(checked ? [...clientIds, id] : clientIds.filter((candidate) => candidate !== id));
	}
</script>

{#snippet channelField()}
	<div class="flex min-w-0 flex-col gap-1">
		<span class="text-xs font-medium text-muted-foreground">{m.posts_channel()}</span>
		<AppSelect
			class="w-full min-w-40 sm:w-48"
			ariaLabel={m.posts_channel()}
			bind:value={channel}
			options={[
				{ value: 'all', label: m.posts_all_channels() },
				...channels.map((option) => ({ value: option.value, label: option.label }))
			]}
		/>
	</div>
{/snippet}

{#snippet statusField()}
	{#if showStatus}
		<div class="flex min-w-0 flex-col gap-1">
			<span class="text-xs font-medium text-muted-foreground">{m.common_status()}</span>
			<AppSelect
				class="w-full min-w-40 sm:w-48"
				ariaLabel={m.common_status()}
				bind:value={status}
				options={[
					{ value: 'all', label: m.settings_team_all_statuses() },
					...statusOptions.map((value) => ({ value, label: overviewStatusLabel(value) }))
				]}
			/>
		</div>
	{/if}
{/snippet}

<div class={['hidden flex-wrap items-end gap-3 sm:flex', className]} data-testid="overview-filters">
	{#if clients.length > 0}
		<div class="flex min-w-0 flex-col gap-1">
			<span class="text-xs font-medium text-muted-foreground">{m.overview_client()}</span>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="outline"
							class="w-56 justify-between"
							aria-label={`${m.overview_client()}: ${clientSummary}`}
							data-active={clientIds.length > 0 ? '' : undefined}
						>
							<span class="truncate">{clientSummary}</span>
							<ThemeIcon role="chevron-down" class="size-4 shrink-0 text-muted-foreground" />
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content class="max-h-80 w-64 overflow-y-auto" align="start">
					<DropdownMenu.Label>{m.overview_client()}</DropdownMenu.Label>
					<DropdownMenu.CheckboxItem
						checked={clientIds.length === 0}
						closeOnSelect={false}
						onCheckedChange={() => setClients([])}
					>
						{m.overview_all_clients()}
					</DropdownMenu.CheckboxItem>
					<DropdownMenu.Separator />
					{#if recentClients.length > 0}
						<DropdownMenu.Label class="text-xs font-medium text-muted-foreground"
							>{m.client_memory_recent()}</DropdownMenu.Label
						>
						{#each recentClients as client (client.value)}
							<DropdownMenu.CheckboxItem
								checked={clientIds.includes(client.value)}
								closeOnSelect={false}
								data-recent-client
								onCheckedChange={(checked) => toggleClient(client.value, checked)}
							>
								<span class="truncate">{client.label}</span>
							</DropdownMenu.CheckboxItem>
						{/each}
						{#if otherClients.length > 0}
							<DropdownMenu.Separator />
							<DropdownMenu.Label class="text-xs font-medium text-muted-foreground"
								>{m.client_memory_others()}</DropdownMenu.Label
							>
						{/if}
					{/if}
					{#each otherClients as client (client.value)}
						<DropdownMenu.CheckboxItem
							checked={clientIds.includes(client.value)}
							closeOnSelect={false}
							onCheckedChange={(checked) => toggleClient(client.value, checked)}
						>
							<span class="truncate">{client.label}</span>
						</DropdownMenu.CheckboxItem>
					{/each}
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
	{/if}
	{@render channelField()}
	{@render statusField()}
	{#if active}
		<Button variant="outline" size="sm" class="ms-auto" onclick={onclear}>
			{m.common_clear_filters()}
		</Button>
	{/if}
</div>

<div class={['sm:hidden', className]}>
	<Sheet.Root bind:open={sheetOpen}>
		<Sheet.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="sm" class="min-h-11 gap-1.5">
					<ThemeIcon role="filter" class="size-4" />
					{m.common_filters()}
					{#if activeCount}<span class="rounded-sm bg-muted px-1.5 text-xs">{activeCount}</span
						>{/if}
				</Button>
			{/snippet}
		</Sheet.Trigger>
		<Sheet.Content side="bottom" class="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-xl">
			<Sheet.Header class="border-b">
				<Sheet.Title>{m.common_filters()}</Sheet.Title>
				<Sheet.Description class="sr-only">{m.overview_filters_description()}</Sheet.Description>
			</Sheet.Header>
			<div class="space-y-4 p-4">
				{#if clients.length > 0}
					<fieldset class="space-y-1">
						<legend class="text-xs font-medium text-muted-foreground">{m.overview_client()}</legend>
						<div class="divide-y rounded-lg border">
							<Label class="flex min-h-11 items-center gap-3 px-3 text-sm font-normal">
								<Checkbox checked={clientIds.length === 0} onCheckedChange={() => setClients([])} />
								<span class="truncate">{m.overview_all_clients()}</span>
							</Label>
							{#each [...recentClients, ...otherClients] as client (client.value)}
								<Label class="flex min-h-11 items-center gap-3 px-3 text-sm font-normal">
									<Checkbox
										checked={clientIds.includes(client.value)}
										onCheckedChange={(checked) => toggleClient(client.value, checked === true)}
									/>
									<span class="truncate">{client.label}</span>
								</Label>
							{/each}
						</div>
					</fieldset>
				{/if}
				{@render channelField()}
				{@render statusField()}
				{@render extra?.()}
			</div>
			<Sheet.Footer class="flex-row gap-2 border-t">
				<Button
					variant="outline"
					class="min-h-11 flex-1"
					disabled={activeCount === 0}
					onclick={onclear}>{m.common_clear_filters()}</Button
				>
				<Button class="min-h-11 flex-1" onclick={() => (sheetOpen = false)}
					>{m.common_done()}</Button
				>
			</Sheet.Footer>
		</Sheet.Content>
	</Sheet.Root>
</div>

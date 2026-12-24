<script lang="ts">
	import type { Snippet } from 'svelte';
	import { mergeProps } from 'bits-ui';
	import { Button } from '@openpost/ui/components/button';
	import * as DropdownMenu from '@openpost/ui/components/dropdown-menu';
	import * as Tooltip from '@openpost/ui/components/tooltip';
	import { ProtectedIcon, ThemeIcon } from '@openpost/ui/themes/icons/index';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.ts';

	interface Props {
		primary:
			| {
					kind: 'edit';
					saving: boolean;
					enabled: boolean;
					onSave: () => Promise<boolean>;
					onMoveToDrafts?: () => Promise<void>;
			  }
			| {
					kind: 'schedule';
					/** The quick action, kept in the menu: next queue slot or the chosen time. */
					label: string;
					/** The draft keeps a date it cannot be queued for yet. */
					plannedLabel?: string;
					busy: boolean;
					enabled: boolean;
					disabledReason: string;
					blockedReasons: string[];
					onBlocked?: () => void;
					onQuickSchedule: () => void | Promise<void>;
			  };
		scheduleLabel: string;
		busy: boolean;
		deleting: boolean;
		canOpenSchedule: boolean;
		canPublish: boolean;
		publishDisabledReason: string;
		/** Save draft sits first in the bar; it is never blocked by a failed upload. */
		saveDraftLabel?: string;
		canSaveDraft?: boolean;
		onSaveDraft?: () => void | Promise<void>;
		/** The Send for approval control, shown between Save draft and Schedule. */
		reviewAction?: Snippet;
		/** Keyboard shortcut for the quick schedule action, shown in the menu. */
		shortcutHint?: string;
		class?: string;
		onSchedule: () => void;
		/** The menu opened; load what its items open. */
		onMenuOpen?: () => void;
		onPublish: () => Promise<void>;
		onDelete?: (event: MouseEvent) => void;
	}

	let {
		primary,
		scheduleLabel,
		busy,
		deleting,
		canOpenSchedule,
		canPublish,
		publishDisabledReason,
		saveDraftLabel = '',
		canSaveDraft = true,
		onSaveDraft,
		reviewAction,
		shortcutHint = '',
		class: className = '',
		onSchedule,
		onMenuOpen,
		onPublish,
		onDelete
	}: Props = $props();
	const editing = $derived(primary.kind === 'edit');
	const quickActionReason = $derived.by(() => {
		if (primary.kind !== 'schedule') return '';
		return primary.blockedReasons.join(' ') || primary.disabledReason;
	});
</script>

<div
	class={cn(
		'flex min-w-0 items-center justify-end gap-1.5 md:gap-2',
		!editing && 'flex-wrap max-md:[&>*]:flex-1',
		// The date takes its own line on a phone rather than losing its end.
		editing && 'max-md:flex-wrap',
		className
	)}
	data-testid={editing ? 'composer-edit-actions' : 'composer-action-controls'}
>
	{#if primary.kind === 'edit'}
		<Button
			type="button"
			variant="outline"
			size="sm"
			class="h-11 max-w-full min-w-0 shrink gap-1.5 px-3 md:h-8 max-md:grow"
			disabled={busy || !canOpenSchedule}
			onclick={onSchedule}
			aria-label={scheduleLabel
				? m.compose_change_schedule({ schedule: scheduleLabel })
				: m.compose_schedule()}
			data-testid="composer-edit-schedule"
		>
			<ThemeIcon role="calendar" class="size-3.5" />
			<span class="truncate">{scheduleLabel || m.compose_schedule()}</span>
		</Button>
		<Button
			variant="focal"
			size="sm"
			class="h-11 shrink-0 gap-1.5 px-3 md:h-8 max-md:grow"
			onclick={primary.onSave}
			disabled={busy || !primary.enabled}
			data-testid="composer-save-changes"
		>
			{#if primary.saving}<ProtectedIcon
					icon="loading"
					class="size-3.5 animate-spin motion-reduce:animate-none"
				/>{/if}
			<span>{primary.saving ? m.common_saving() : m.common_save_changes()}</span>
		</Button>
		{@render deliveryMenu()}
	{:else}
		<Button
			type="button"
			variant="outline"
			size="sm"
			class="min-h-11 md:min-h-8 max-md:px-2 max-md:text-xs max-md:leading-tight max-md:whitespace-normal [@media(pointer:coarse)]:min-h-11"
			disabled={busy || !canSaveDraft}
			onclick={onSaveDraft}>{saveDraftLabel}</Button
		>
		{@render reviewAction?.()}
		<div class="inline-flex shrink-0 items-center gap-1.5 max-md:flex">
			<Tooltip.Tip label={scheduleLabel} hint={canOpenSchedule ? '' : publishDisabledReason}>
				{#snippet trigger(tipProps)}
					<Button
						{...tipProps}
						type="button"
						variant="focal"
						size="sm"
						class="min-h-11 md:min-h-8 max-md:flex-1 max-md:px-2 max-md:text-xs [@media(pointer:coarse)]:min-h-11"
						disabled={busy || !canOpenSchedule}
						onclick={onSchedule}
						data-testid="composer-primary-delivery-action">{scheduleLabel}</Button
					>
				{/snippet}
			</Tooltip.Tip>
			{@render deliveryMenu()}
		</div>
	{/if}
</div>

{#snippet deliveryMenu()}
	<DropdownMenu.Root onOpenChange={(opened) => opened && onMenuOpen?.()}>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Tooltip.Tip label={m.compose_other_ways_to_publish()}>
					{#snippet trigger(tipProps)}
						<Button
							{...mergeProps(tipProps, props)}
							type="button"
							variant="outline"
							size="icon"
							class="size-11 shrink-0 md:size-8"
							disabled={busy || deleting}
							aria-label={m.compose_other_ways_to_publish()}
							data-testid={editing ? 'composer-edit-menu' : 'composer-delivery-menu'}
						>
							<ThemeIcon role="chevron-down" class="size-3.5" />
						</Button>
					{/snippet}
				</Tooltip.Tip>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content class={editing ? 'w-60' : 'w-64'} align="end">
			{#if primary.kind === 'schedule'}
				<DropdownMenu.Item disabled={!canOpenSchedule} onSelect={onSchedule}>
					<ThemeIcon role="calendar" class="size-4" />
					{scheduleLabel}
				</DropdownMenu.Item>
				<DropdownMenu.Item
					disabled={!primary.enabled || primary.busy}
					reason={primary.enabled ? undefined : quickActionReason}
					onSelect={primary.onQuickSchedule}
				>
					<ThemeIcon role="calendar" class="size-4" />
					{primary.label}{shortcutHint ? ` · ${shortcutHint}` : ''}
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item
				disabled={!canPublish}
				reason={canPublish ? undefined : publishDisabledReason}
				onSelect={onPublish}
			>
				<ThemeIcon role="send" class="size-4" />
				<span class="min-w-0">
					{m.compose_publish_now()}
					<!-- Menus explain a disabled row on hover, which touch does not have. -->
					{#if !canPublish && publishDisabledReason}<span
							aria-hidden="true"
							class="hidden text-xs text-balance text-foreground pointer-coarse:block"
							>{publishDisabledReason}</span
						>{/if}
				</span>
			</DropdownMenu.Item>
			{#if primary.kind === 'edit' && primary.onMoveToDrafts}
				<DropdownMenu.Item onclick={primary.onMoveToDrafts} data-testid="composer-move-to-drafts">
					<ThemeIcon role="file" class="size-4" />
					{m.compose_move_to_drafts()}
				</DropdownMenu.Item>
			{/if}
			{#if onDelete}
				<DropdownMenu.Separator />
				<DropdownMenu.Item
					class="text-destructive focus:text-destructive"
					disabled={deleting}
					onclick={(event) => onDelete?.(event as MouseEvent)}
					data-testid="composer-delete"
				>
					{#if deleting}
						<ProtectedIcon icon="loading" class="size-4 animate-spin motion-reduce:animate-none" />
					{:else}
						<ThemeIcon role="delete" class="size-4" />
					{/if}
					{m.common_delete()}
				</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

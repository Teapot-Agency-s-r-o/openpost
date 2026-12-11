<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Tip } from '#lib/components/ui/tooltip/index.ts';
	import { mergeProps } from 'bits-ui';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { ProtectedIcon, ThemeIcon } from '#lib/themes/icons/index.ts';
	import { cn } from '#lib/utils.ts';

	interface Props {
		scheduleLabel: string;
		saveDraftLabel: string;
		canSaveDraft: boolean;
		onSaveDraft: () => void | Promise<void>;
		reviewAction?: Snippet;
		quickScheduleLabel: string;
		publishLabel: string;
		moreLabel: string;
		deleteLabel?: string;
		busy?: boolean;
		deleting?: boolean;
		quickScheduleBusy?: boolean;
		canOpenSchedule?: boolean;
		canQuickSchedule?: boolean;
		canPublish?: boolean;
		quickScheduleDisabledReason?: string;
		scheduleDisabledReason?: string;
		publishDisabledReason?: string;
		/** Why the primary action cannot run yet. The blocked primary stays focusable and lists them. */
		blockedReasons?: string[];
		/** Keyboard shortcut for the primary action, shown in its tooltip. */
		shortcutHint?: string;
		class?: string;
		onSchedule: () => void;
		onQuickSchedule: () => void | Promise<void>;
		onPublish: () => void | Promise<void>;
		onDelete?: (event: MouseEvent) => void | Promise<void>;
	}

	let {
		scheduleLabel,
		saveDraftLabel,
		canSaveDraft,
		onSaveDraft,
		reviewAction,
		quickScheduleLabel,
		publishLabel,
		moreLabel,
		deleteLabel = '',
		busy = false,
		deleting = false,
		quickScheduleBusy = false,
		canOpenSchedule = true,
		canQuickSchedule = true,
		canPublish = true,
		quickScheduleDisabledReason = '',
		scheduleDisabledReason = '',
		publishDisabledReason = '',
		blockedReasons = [],
		shortcutHint = '',
		class: className = '',
		onSchedule,
		onQuickSchedule,
		onPublish,
		onDelete
	}: Props = $props();
	const quickActionReason = $derived(blockedReasons.join(' ') || quickScheduleDisabledReason);
</script>

<div
	class={cn(
		'flex min-w-0 flex-wrap items-center justify-end gap-1.5 md:gap-2 max-md:[&>*]:flex-1',
		className
	)}
	data-testid="composer-action-controls"
>
	<Button
		type="button"
		variant="outline"
		size="sm"
		class="min-h-11 max-md:px-2 max-md:text-xs max-md:leading-tight max-md:whitespace-normal md:min-h-8 [@media(pointer:coarse)]:min-h-11"
		disabled={busy || !canSaveDraft}
		onclick={onSaveDraft}>{saveDraftLabel}</Button
	>
	{@render reviewAction?.()}
	<div class="inline-flex shrink-0 items-center gap-1.5 max-md:flex">
		<Tip label={scheduleLabel} hint={canOpenSchedule ? '' : scheduleDisabledReason}>
			{#snippet trigger(tipProps)}
				<Button
					{...tipProps}
					type="button"
					size="sm"
					class="min-h-11 max-md:flex-1 max-md:px-2 max-md:text-xs md:min-h-8 [@media(pointer:coarse)]:min-h-11"
					disabled={busy || !canOpenSchedule}
					onclick={onSchedule}
					data-testid="composer-primary-delivery-action">{scheduleLabel}</Button
				>
			{/snippet}
		</Tip>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Tip label={moreLabel}>
						{#snippet trigger(tipProps)}
							<Button
								{...mergeProps(tipProps, props)}
								type="button"
								variant="outline"
								size="icon"
								class="size-11 shrink-0 md:size-8"
								disabled={busy || deleting}
								aria-label={moreLabel}
								data-testid="composer-delivery-menu"
							>
								<ThemeIcon role="chevron-down" class="size-3.5" />
							</Button>
						{/snippet}
					</Tip>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content class="w-64" align="end">
				<DropdownMenu.Item
					disabled={!canQuickSchedule || quickScheduleBusy}
					reason={canQuickSchedule ? undefined : quickActionReason}
					onSelect={onQuickSchedule}
				>
					<ThemeIcon role="calendar" class="size-4" />
					{quickScheduleLabel}{shortcutHint ? ` · ${shortcutHint}` : ''}
				</DropdownMenu.Item>
				<DropdownMenu.Item
					disabled={!canPublish}
					reason={canPublish ? undefined : publishDisabledReason}
					onSelect={onPublish}
				>
					<ThemeIcon role="send" class="size-4" />
					{publishLabel}
				</DropdownMenu.Item>
				{#if onDelete}
					<DropdownMenu.Separator />
					<DropdownMenu.Item
						class="text-destructive focus:text-destructive"
						disabled={deleting}
						onclick={(event) => onDelete?.(event as MouseEvent)}
						data-testid="composer-delete"
					>
						{#if deleting}
							<ProtectedIcon
								icon="loading"
								class="size-4 animate-spin motion-reduce:animate-none"
							/>
						{:else}
							<ThemeIcon role="delete" class="size-4" />
						{/if}
						{deleteLabel}
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
</div>

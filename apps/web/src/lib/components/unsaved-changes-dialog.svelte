<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { UnsavedChangesContext } from '#lib/unsaved-changes.svelte.ts';

	interface Props {
		changes: UnsavedChangesContext;
	}

	let { changes }: Props = $props();
	const request = $derived(changes.request);
</script>

<Dialog.Root
	open={Boolean(request)}
	onOpenChange={(open) => {
		if (!open) changes.answer(false);
	}}
>
	<Dialog.Content showCloseButton={false} class="sm:max-w-md" data-testid="unsaved-changes-dialog">
		<Dialog.Header>
			<Dialog.Title>
				{request?.blocking
					? m.unsaved_changes_wait_title()
					: request?.canSave
						? m.compose_leave_title()
						: m.unsaved_changes_title()}
			</Dialog.Title>
			<Dialog.Description>{request?.message}</Dialog.Description>
		</Dialog.Header>
		{#if request?.error}
			<p class="text-sm text-destructive" role="alert">{request.error}</p>
		{/if}
		<Dialog.Footer>
			{#if request?.blocking}
				<Button class="w-full sm:w-auto" onclick={() => changes.answer(false)}>
					{m.common_done()}
				</Button>
			{:else}
				<Button
					variant="outline"
					class="w-full sm:w-auto"
					disabled={request?.saving}
					onclick={() => changes.answer(false)}
				>
					{request?.canSave ? m.compose_leave_stay() : m.common_keep_editing()}
				</Button>
				<Button
					variant="destructive"
					class="w-full sm:w-auto"
					disabled={request?.saving}
					onclick={() => changes.answer(true)}
				>
					{m.unsaved_changes_discard()}
				</Button>
				{#if request?.canSave}
					<Button
						class="w-full sm:w-auto"
						disabled={request.saving}
						aria-busy={request.saving}
						onclick={() => changes.saveAndLeave()}
					>
						{request.saving ? m.common_saving() : m.compose_save_and_leave()}
					</Button>
				{/if}
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

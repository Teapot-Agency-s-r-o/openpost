<script lang="ts">
	import { Button } from '@openpost/ui/components/button';
	import * as Dialog from '@openpost/ui/components/dialog';
	import { m } from '#lib/paraglide/messages.js';

	let { disabled, onReject }: { disabled: boolean; onReject: () => void } = $props();
	let open = $state(false);
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" class="min-h-11 text-destructive" {disabled}>
				{m.review_reject()}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content class="sm:max-w-md" style="--dither-button-opacity: 0">
		<Dialog.Header>
			<Dialog.Title>{m.review_reject()}</Dialog.Title>
			<Dialog.Description>{m.review_reject_description()}</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (open = false)}>{m.common_cancel()}</Button>
			<Button
				variant="destructive"
				{disabled}
				onclick={() => {
					open = false;
					onReject();
				}}>{m.review_reject()}</Button
			>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

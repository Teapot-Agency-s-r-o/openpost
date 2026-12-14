<script lang="ts">
	import { tick } from 'svelte';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		enabled,
		value,
		disabled = false,
		unsupported = false,
		onToggle,
		onInput
	}: {
		enabled: boolean;
		value: string;
		disabled?: boolean;
		/** None of the selected channels supports first comments. */
		unsupported?: boolean;
		onToggle: (next: boolean) => void;
		onInput: (value: string) => void;
	} = $props();
	let field = $state<HTMLTextAreaElement | null>(null);
	async function toggle() {
		const next = !enabled;
		onToggle(next);
		if (next) {
			await tick();
			field?.focus();
		}
	}
</script>

<div class="grid gap-2">
	<div class="flex items-center justify-between gap-3">
		<span id="composer-first-comment-toggle-label" class="text-sm font-medium"
			>{m.compose_first_comment_toggle()}</span
		>
		<button
			type="button"
			role="switch"
			id="composer-first-comment-toggle"
			aria-checked={enabled}
			aria-labelledby="composer-first-comment-toggle-label"
			aria-describedby="composer-first-comment-explain"
			disabled={disabled || unsupported}
			class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border bg-muted transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-checked:border-transparent aria-checked:bg-primary [@media(pointer:coarse)]:before:absolute [@media(pointer:coarse)]:before:-inset-2.5"
			onclick={() => void toggle()}
			data-testid="composer-first-comment-toggle"
		>
			<span
				aria-hidden="true"
				class={[
					'absolute start-0.5 size-4.5 rounded-full bg-background shadow transition-transform motion-reduce:transition-none',
					enabled && 'translate-x-5 rtl:-translate-x-5'
				]}
			></span>
		</button>
	</div>
	<p class="text-xs text-muted-foreground" id="composer-first-comment-explain">
		{m.compose_first_comment_explain()}
	</p>
	{#if unsupported}
		<p class="text-xs text-muted-foreground">{m.compose_first_comment_unsupported()}</p>
	{:else if enabled}
		<Textarea
			id="composer-first-comment"
			class="min-h-16"
			aria-label={m.publishing_setting_first_comment()}
			aria-describedby="composer-first-comment-explain"
			bind:ref={field}
			{value}
			oninput={(event) => onInput(event.currentTarget.value)}
			{disabled}
		/>
	{/if}
</div>

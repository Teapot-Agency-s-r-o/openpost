<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.ts';

	interface Props {
		/** Position in the composer, shown in the badge. */
		number: number;
		title: string;
		/** Small note after the title, for example "optional". */
		note?: string;
		id?: string;
		class?: string;
		children: Snippet;
	}

	let { number, title, note = '', id, class: className = '', children }: Props = $props();
	const headingId = $derived(id ? `${id}-heading` : undefined);
</script>

<section
	{id}
	class={cn('mb-3 rounded-xl border bg-card p-3.5 md:p-4', className)}
	aria-labelledby={headingId}
	data-testid="composer-step"
	data-step={number}
>
	<div class="mb-2.5 flex items-center gap-2.5">
		<span
			class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums"
			aria-hidden="true">{number}</span
		>
		<h2 id={headingId} class="text-sm font-semibold">{title}</h2>
		{#if note}<span class="text-xs text-muted-foreground">{note}</span>{/if}
	</div>
	{@render children()}
</section>

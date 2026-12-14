<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.ts';

	interface Props {
		/** Names of the clients the page is narrowed to. */
		names: string[];
		/** The choice came back from the last visit rather than a click on this page. */
		restored?: boolean;
		onshowall: () => void;
		class?: string;
	}

	let { names, restored = false, onshowall, class: className }: Props = $props();
	const joined = $derived(names.join(', '));
</script>

{#if names.length > 0}
	<!-- Light turquoise tint with dark text: white text is reserved for solid turquoise. -->
	<div
		role="status"
		data-testid="client-memory-banner"
		class={cn(
			'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground',
			className
		)}
	>
		<span class="min-w-0 flex-1">
			<strong class="font-semibold" data-testid="client-memory-names">
				{names.length === 1
					? m.client_memory_viewing_one({ name: joined })
					: m.client_memory_viewing_many({ names: joined })}
			</strong>
			{#if restored}
				{names.length === 1 ? m.client_memory_last_one() : m.client_memory_last_many()}
			{/if}
		</span>
		<Button
			variant="link"
			size="sm"
			class="h-auto min-h-8 p-0 text-foreground underline"
			data-testid="client-memory-show-all"
			onclick={onshowall}>{m.client_memory_show_all()}</Button
		>
	</div>
{/if}

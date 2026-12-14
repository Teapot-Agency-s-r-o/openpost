<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { m } from '#lib/paraglide/messages.js';

	let {
		toastId,
		title,
		description = '',
		actionLabel,
		onAction
	}: {
		toastId: string;
		title: string;
		description?: string;
		actionLabel: string;
		onAction: () => void;
	} = $props();
</script>

<div
	class="relative flex w-[min(30rem,calc(100vw-2rem))] flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] bg-[#1A1A1A] px-3.5 py-3 text-white shadow-[0_8px_24px_rgba(26,26,26,0.25)]"
	role="status"
	data-testid="review-sent-toast"
>
	<span
		class="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#3BC1CA] text-[15px] font-extrabold text-white"
		aria-hidden="true">✓</span
	>
	<div class="min-w-0 flex-1 text-sm leading-snug">
		<p class="font-bold" style="font-weight: 700">{title}</p>
		{#if description}<p class="break-words">{description}</p>{/if}
	</div>
	<button
		type="button"
		class="min-h-9 shrink-0 rounded-lg bg-[#3BC1CA] px-3 text-sm font-semibold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none max-sm:order-last max-sm:w-full"
		onclick={() => {
			onAction();
			toast.dismiss(toastId);
		}}>{actionLabel}</button
	>
	<button
		type="button"
		class="flex size-8 shrink-0 items-center justify-center rounded-md text-base text-white/70 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
		aria-label={m.common_close()}
		onclick={() => toast.dismiss(toastId)}>✕</button
	>
</div>

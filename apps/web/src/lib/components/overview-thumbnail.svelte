<script lang="ts">
	import MediaPreviewImage from '#lib/components/media-preview-image.svelte';
	import { getAuthenticatedMediaURL } from '#lib/media-url.ts';
	import { ThemeIcon } from '@openpost/ui/themes/icons/index';
	import { channelCode } from '#lib/publications/overview-status.ts';
	import { cn, getPlatformName } from '#lib/utils.ts';

	type Media = { id: string; poster_thumbnail_url?: string | null } | undefined;

	interface Props {
		media: Media;
		/** Platforms the post goes to; one small code badge each. */
		platforms: string[];
		/** Media ids whose preview failed to load, shared with the page. */
		missing?: { has(id: string): boolean; add(id: string): void };
		class?: string;
		badgeClass?: string;
	}

	let { media, platforms, missing, class: className, badgeClass }: Props = $props();
	const hasMedia = $derived(Boolean(media && !missing?.has(media.id)));
	let localMissing = $state(false);
</script>

<span
	class={cn(
		'relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground',
		className
	)}
	data-testid="overview-thumbnail"
>
	{#if media && hasMedia && !localMissing}
		{#if media.poster_thumbnail_url}
			<img
				src={getAuthenticatedMediaURL(media.poster_thumbnail_url)}
				alt=""
				loading="lazy"
				class="size-full object-cover"
				onerror={() => {
					if (missing) missing.add(media.id);
					else localMissing = true;
				}}
			/>
		{:else}
			<MediaPreviewImage
				mediaId={media.id}
				alt=""
				class="size-full object-cover"
				onMissing={() => {
					if (missing) missing.add(media.id);
					else localMissing = true;
				}}
			/>
		{/if}
	{:else}
		<ThemeIcon role="image" class="size-1/3 min-h-4 min-w-4" />
	{/if}
	{#if platforms.length > 0}
		<span class="absolute start-1 top-1 flex flex-wrap gap-0.5" data-testid="overview-channels">
			{#each platforms.slice(0, 3) as platform (platform)}
				<span
					title={getPlatformName(platform)}
					class={cn(
						'inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-[5px] bg-card px-1 text-[9.5px] leading-none font-bold text-foreground shadow-sm',
						badgeClass
					)}
					><span aria-hidden="true">{channelCode(platform)}</span><span class="sr-only"
						>{getPlatformName(platform)}</span
					></span
				>
			{/each}
		</span>
	{/if}
</span>

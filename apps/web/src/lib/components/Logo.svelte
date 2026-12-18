<script lang="ts">
	import type { AppBrandingProfile } from '@openpost/query-catalog';
	import { appBranding } from '#lib/app-branding.svelte.ts';
	interface Props {
		class?: string;
		width?: number;
		height?: number;
		showText?: boolean;
		decorative?: boolean;
		branding?: AppBrandingProfile;
	}

	let {
		class: className = '',
		width = 100,
		height = 28,
		showText = false,
		decorative = false,
		branding
	}: Props = $props();
	const size = $derived(Math.min(width, height));
	const profile = $derived(branding ?? appBranding.profile);
	let failed = $state<string[]>([]);
	const imageURL = $derived(
		profile.logo?.url && !failed.includes(profile.logo.url) ? profile.logo.url : undefined
	);
</script>

<div class="flex max-w-full min-w-0 items-center gap-2 {className}">
	{#if imageURL}
		<img
			src={imageURL}
			alt={decorative || showText ? '' : profile.display_name}
			aria-hidden={decorative ? 'true' : undefined}
			width={size}
			height={size}
			style:height={`${size}px`}
			style:max-width={`${size}px`}
			class="min-w-0 shrink-0 object-contain"
			onerror={() => {
				if (imageURL) failed = [...failed, imageURL];
			}}
		/>
	{:else}
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="22 22 234 184"
			width={size}
			height={size}
			role={decorative || showText ? undefined : 'img'}
			aria-label={decorative || showText ? undefined : profile.display_name}
			aria-hidden={decorative || showText ? 'true' : undefined}
			class="h-auto max-w-full shrink-0"
			data-teapot-mark
		>
			<!-- Teapot brand mark (brand book), always turquoise. -->
			<g fill="#3bc1ca">
				<path d="m200.24,101.83c-4.06.66-7.12-2.09-7.99-4.93-.29-.92-.47-2.45-.5-2.9-.36-5.29-1.69-11.01-3.24-15.13-.02-.04-.03-.08-.05-.12-.89-2.37,1.98-4.33,3.87-2.64.04.03.07.06.1.09,3.9,3.55,7.4,7.52,10.28,11.16,2.13,2.69,2.88,4.9,3.1,6.06.75,4.07-1.48,7.75-5.56,8.42m-64.69,41.78c-3.03,0-6-.31-8.86-.9-.1-.02-.21-.05-.31-.07-.05,0-.1-.02-.15-.03-.1-.02-.2-.04-.29-.06-.04-.01-.08-.02-.12-.03-.04,0-.09-.02-.13-.03-.38-.09-.75-.18-1.12-.28,0,0,0,0-.01,0-.09-.02-.18-.04-.26-.07-.53-.14-1.05-.29-1.57-.45-.17-.05-.34-.1-.51-.16-.03,0-.06-.02-.09-.03-.06-.02-.12-.04-.18-.06-.01,0-.03,0-.04-.01-.04-.01-.07-.02-.11-.04-.28-.09-.56-.19-.84-.29,0,0-.01,0-.02,0,0,0-.02,0-.03-.01-.4-.14-.8-.3-1.2-.45-.18-.07-.35-.14-.53-.21-15.94-6.47-27.18-22.1-27.18-40.36,0-24.05,19.49-43.54,43.54-43.54,3.03,0,6,.31,8.86.9.1.02.21.05.31.07.05,0,.1.02.15.03.1.02.2.04.29.06.04,0,.08.02.12.03.04,0,.09.02.13.03.38.09.75.18,1.12.28,0,0,0,0,.01,0,.09.02.18.04.26.07.53.14,1.05.29,1.57.45.17.05.34.1.51.16.03,0,.06.02.09.03.06.02.12.04.18.06.01,0,.03,0,.04.02.04.01.07.02.11.04.28.09.56.19.84.29,0,0,.01,0,.02,0,0,0,.02,0,.03.01.4.14.8.3,1.2.45.18.07.35.14.53.21,15.94,6.47,27.18,22.09,27.18,40.36,0,24.05-19.49,43.54-43.54,43.54m3.87-101.53h0c-.11,0-.21,0-.32,0-.33-.01-.67-.02-1.01-.04-.6-.02-1.2-.03-1.81-.04h-.75c-13.41,0-25.76,4.55-35.59,12.18.07-.06.14-.12.22-.17-.11.09-.22.17-.33.26-.09.07-.17.13-.26.2-6.64,5.19-12.47,11.77-17.64,19.34-3.91,5.72-6.77,11.31-10.16,13.62-3.52,2.38-8.86,2.61-13.28-1.57-3.18-3.01-7.06-7.98-12.72-7.98h-5.58c7.63,44.32,45.4,78.33,91.46,80.16h0c.11,0,.21,0,.32,0,.34.01.67.02,1.01.04.6.02,1.2.03,1.81.04h.75c13.41,0,25.76-4.55,35.59-12.18-.07.06-.14.12-.22.17.11-.08.22-.17.33-.26.09-.07.17-.13.26-.2,6.64-5.19,12.47-11.77,17.64-19.34,3.91-5.72,6.77-11.31,10.16-13.62,3.52-2.38,8.86-2.61,13.28,1.57,3.18,3.01,7.06,7.98,12.72,7.98h5.58c-7.63-44.32-45.4-78.33-91.46-80.16" />
				<path d="m149.25,82.16h-34.66v5.66c0,4.01,3.25,7.26,7.26,7.26h7.26v28.99h5.63c4.01,0,7.26-2.21,7.26-6.22v-22.77h14.52v-5.66c0-4.01-3.25-7.26-7.26-7.26" />
			</g>
		</svg>
	{/if}
	{#if showText}
		<span
			class="truncate font-brand leading-none font-extrabold tracking-[-0.02em] text-sidebar-foreground"
			>{#if profile.display_name === 'Teapot Social'}Teapot <span class="text-[#3bc1ca]"
					>Social</span
				>{:else}{profile.display_name}{/if}</span
		>
	{/if}
</div>

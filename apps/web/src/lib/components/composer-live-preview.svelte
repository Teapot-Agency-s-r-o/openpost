<script lang="ts">
	import type { PreviewModel } from '@openpost/social-preview';
	import type { SocialAccount } from '#lib/api/client.ts';
	import { Tabs, TabsList, TabsTrigger } from '#lib/components/ui/tabs/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getPlatformName } from '#lib/utils.ts';
	import ComposerPreview from './composer-preview.svelte';

	interface Props {
		/** The selected channels, one preview tab each. */
		accounts: SocialAccount[];
		activeAccountId: string;
		accountLabel: (account: SocialAccount) => string;
		modelFor: (account: SocialAccount) => PreviewModel;
		/** The first comment as it will be added under the post on this channel; empty when none. */
		firstCommentFor: (account: SocialAccount) => string;
		onActivate: (accountId: string) => void;
	}

	let { accounts, activeAccountId, accountLabel, modelFor, firstCommentFor, onActivate }: Props =
		$props();

	const active = $derived(
		accounts.find((account) => account.id === activeAccountId) ?? accounts[0]
	);
	// Several channels on one network are told apart by their name.
	const tabLabels = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const account of accounts) {
			const key = getPlatformName(account.platform);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		return new Map(
			accounts.map((account) => {
				const network = getPlatformName(account.platform);
				return [
					account.id,
					(counts.get(network) ?? 0) > 1 ? `${network} · ${accountLabel(account)}` : network
				];
			})
		);
	});
	const firstComment = $derived(active ? firstCommentFor(active).trim() : '');
</script>

{#if active}
	<div class="flex min-w-0 flex-col gap-3" data-testid="composer-live-preview">
		<p class="flex items-center gap-2 text-xs text-muted-foreground" role="status">
			<span
				class="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
				aria-hidden="true"
			></span>
			{m.compose_preview_live()}
		</p>
		<Tabs value={active.id} onValueChange={onActivate} class="min-w-0">
			<TabsList
				class="w-full min-w-0 justify-start gap-1 overflow-x-auto"
				aria-label={m.compose_preview_as()}
			>
				{#each accounts as account (account.id)}
					<TabsTrigger
						value={account.id}
						class="max-w-full flex-none px-3"
						data-testid="composer-preview-tab"
					>
						{tabLabels.get(account.id)}
					</TabsTrigger>
				{/each}
			</TabsList>
		</Tabs>
		<ComposerPreview model={modelFor(active)} />
		{#if firstComment}
			<div
				class="rounded-lg border bg-card p-3 text-sm"
				data-testid="composer-preview-first-comment"
			>
				<p class="break-words whitespace-pre-wrap">
					<span class="font-semibold">{accountLabel(active)}</span>
					{firstComment}
				</p>
				<p class="mt-1 text-xs text-muted-foreground">{m.compose_first_comment_preview_hint()}</p>
			</div>
		{/if}
		<p class="text-xs text-muted-foreground">{m.compose_preview_sample_hint()}</p>
	</div>
{/if}

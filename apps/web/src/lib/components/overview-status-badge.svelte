<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import {
		overviewStatusBadgeClass,
		overviewStatusLabel,
		overviewStatusTone,
		type OverviewStatus
	} from '#lib/publications/overview-status.ts';
	import { cn } from '#lib/utils.ts';

	interface Props {
		status: OverviewStatus;
		class?: string;
	}

	let { status, class: className }: Props = $props();
</script>

<Badge
	tone={overviewStatusTone(status)}
	data-status={status}
	class={cn(
		'self-start whitespace-nowrap [@media(max-width:40rem)]:whitespace-normal',
		overviewStatusBadgeClass(status),
		className
	)}>{overviewStatusLabel(status)}</Badge
>

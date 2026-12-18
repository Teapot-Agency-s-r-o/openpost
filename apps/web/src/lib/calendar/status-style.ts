import type { OverviewStatus } from '#lib/publications/overview-status.ts';

/**
 * Colours of a calendar entry by status, in the approved badge colours:
 * draft grey, pending yellow, changes and failed coral, approved green,
 * scheduled turquoise, published black. A failed post is a coral outline.
 */

/** Compact row: the whole row carries the status colour. */
export function calendarRowClass(status: OverviewStatus): string {
	switch (status) {
		case 'pending':
			return 'border-warning-foreground/25 bg-warning text-warning-foreground hover:brightness-95';
		case 'approved':
			return 'border-success-foreground/20 bg-success text-success-foreground hover:brightness-95';
		case 'changes':
		case 'rejected':
			return 'border-action-destructive-foreground/20 bg-action-destructive text-action-destructive-foreground hover:brightness-95';
		case 'scheduled':
			return 'border-info-foreground/20 bg-info text-info-foreground hover:brightness-95';
		case 'published':
			return 'border-transparent bg-foreground text-background hover:opacity-90';
		case 'failed':
			return 'border-2 border-action-destructive bg-background text-foreground hover:bg-muted/40';
		default:
			return 'border-border bg-muted text-foreground hover:bg-muted/70';
	}
}

/** Preview card: a neutral card with a status-coloured edge. */
export function calendarCardClass(status: OverviewStatus): string {
	const edge = {
		draft: 'border-s-border',
		pending: 'border-s-warning-foreground/60',
		approved: 'border-s-success-foreground/60',
		changes: 'border-s-action-destructive',
		rejected: 'border-s-action-destructive',
		scheduled: 'border-s-info-foreground/60',
		published: 'border-s-foreground',
		failed: 'border-s-action-destructive'
	}[status];
	return [
		'border bg-card text-foreground hover:bg-muted/40 border-s-4',
		edge,
		status === 'failed' ? 'border-2 border-action-destructive' : ''
	]
		.filter(Boolean)
		.join(' ');
}

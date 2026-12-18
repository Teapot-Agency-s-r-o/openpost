import type { ActivityPublicationScope } from '@openpost/query-catalog';
import { m } from '#lib/paraglide/messages.js';
import type { BadgeTone } from '@openpost/ui/components/badge';

/**
 * Status shown on a post in the posts overview and the calendar. It joins the
 * delivery status with the client-review state, so a draft waiting for
 * approval reads differently from a plain draft.
 */
export type OverviewStatus =
	| 'draft'
	| 'pending'
	| 'approved'
	| 'changes'
	| 'rejected'
	| 'scheduled'
	| 'published'
	| 'failed';

export const overviewStatuses: readonly OverviewStatus[] = [
	'draft',
	'pending',
	'approved',
	'changes',
	'rejected',
	'scheduled',
	'published',
	'failed'
];

export function isOverviewStatus(value: string | null | undefined): value is OverviewStatus {
	return overviewStatuses.some((status) => status === value);
}

type StatusSource = {
	status: string;
	scheduled_at?: string | null;
	review_state?: string | null;
};

/** Mirrors the server's activity buckets, then splits drafts by review state. */
export function overviewStatus(publication: StatusSource): OverviewStatus {
	switch (publication.status) {
		case 'published':
			return 'published';
		case 'failed':
			return 'failed';
		case 'scheduled':
		case 'publishing':
			return 'scheduled';
		case 'ready':
			if (publication.scheduled_at) return 'scheduled';
	}
	switch (publication.review_state) {
		case 'pending':
		case 'needs_review':
			return 'pending';
		case 'approved':
			return 'approved';
		case 'rejected':
			return 'rejected';
		case 'changes_requested':
			return 'changes';
		default:
			return 'draft';
	}
}

/** The server filter that returns exactly the posts of one status. */
export interface OverviewStatusScope {
	bucket: ActivityPublicationScope;
	reviewStates?: string[];
}

export function overviewStatusScope(status: OverviewStatus): OverviewStatusScope {
	switch (status) {
		case 'draft':
			return { bucket: 'draft', reviewStates: ['none'] };
		case 'pending':
			return { bucket: 'draft', reviewStates: ['pending', 'needs_review'] };
		case 'approved':
			return { bucket: 'draft', reviewStates: ['approved'] };
		case 'changes':
			return { bucket: 'draft', reviewStates: ['changes_requested'] };
		case 'rejected':
			return { bucket: 'draft', reviewStates: ['rejected'] };
		default:
			return { bucket: status };
	}
}

/** Statuses that are still unscheduled drafts, which the batch actions work on. */
export function isDraftStatus(status: OverviewStatus): boolean {
	return (
		status === 'draft' || status === 'pending' || status === 'approved' || status === 'changes'
	);
}

export function overviewStatusLabel(status: OverviewStatus): string {
	switch (status) {
		case 'draft':
			return m.activity_status_draft();
		case 'pending':
			return m.review_pending();
		case 'approved':
			return m.review_approved();
		case 'changes':
			return m.review_changes_requested();
		case 'rejected':
			return m.review_rejected();
		case 'scheduled':
			return m.activity_status_scheduled();
		case 'published':
			return m.activity_status_published();
		case 'failed':
			return m.activity_status_failed();
	}
}

export function overviewStatusTone(status: OverviewStatus): BadgeTone {
	switch (status) {
		case 'pending':
			return 'warning';
		case 'approved':
			return 'success';
		case 'changes':
		case 'rejected':
		case 'failed':
			return 'destructive';
		case 'scheduled':
			return 'info';
		default:
			return 'neutral';
	}
}

/** Published posts are the one filled badge, so they stand apart from approved ones. */
export function overviewStatusBadgeClass(status: OverviewStatus): string {
	return status === 'published' ? 'border-transparent bg-foreground text-background' : '';
}

const channelCodes = new Map([
	['instagram', 'IG'],
	['facebook', 'FB'],
	['linkedin', 'LI'],
	['tiktok', 'TT'],
	['youtube', 'YT'],
	['threads', 'TH'],
	['bluesky', 'BS'],
	['mastodon', 'MA'],
	['pinterest', 'PI'],
	['x', 'X'],
	['twitter', 'X']
]);

/** Two-letter channel code for the thumbnail badge. */
export function channelCode(platform: string): string {
	const known = channelCodes.get(platform.toLowerCase());
	if (known) return known;
	return platform.slice(0, 2).toUpperCase();
}

/** Every status with the server filter that selects it, for per-status counts. */
export const overviewStatusScopes = {
	draft: overviewStatusScope('draft'),
	pending: overviewStatusScope('pending'),
	approved: overviewStatusScope('approved'),
	changes: overviewStatusScope('changes'),
	rejected: overviewStatusScope('rejected'),
	scheduled: overviewStatusScope('scheduled'),
	published: overviewStatusScope('published'),
	failed: overviewStatusScope('failed')
} satisfies Record<OverviewStatus, OverviewStatusScope>;

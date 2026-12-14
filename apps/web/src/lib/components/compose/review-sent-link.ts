import { workspaceDateKeyFromISO } from './schedule-timezone';

/**
 * Where "Show in calendar" leads after a post is sent for approval: its day in the calendar
 * with the post highlighted, or the posts waiting for approval when it has no date yet.
 */
export function reviewSentLink(
	post: { id: string; scheduled_at?: string | null },
	timeZone: string
): { href: string; dated: boolean } {
	const day = post.scheduled_at ? workspaceDateKeyFromISO(post.scheduled_at, timeZone) : undefined;
	if (!day) return { href: '/publications?tab=pending', dated: false };
	return {
		href: `/calendar?date=${encodeURIComponent(day)}&highlight=${encodeURIComponent(post.id)}`,
		dated: true
	};
}

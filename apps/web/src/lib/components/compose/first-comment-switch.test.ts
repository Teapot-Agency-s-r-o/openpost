import { expect, it } from 'vitest';
import { firstCommentStartsOn, firstCommentSwitchStep } from './first-comment-switch';
import { reviewSentLink } from './review-sent-link';

it('starts off for a new post and on for a post that already has a first comment', () => {
	expect(firstCommentStartsOn('')).toBe(false);
	expect(firstCommentStartsOn('#launch')).toBe(true);
});

it('asks before turning off a comment that has text, and not for an empty one', () => {
	expect(firstCommentSwitchStep(true, '')).toBe('turn-on');
	expect(firstCommentSwitchStep(false, '')).toBe('turn-off');
	expect(firstCommentSwitchStep(false, '   \n')).toBe('turn-off');
	expect(firstCommentSwitchStep(false, '#launch')).toBe('confirm-loss');
});

it('links a dated post to its workspace day in the calendar and highlights it', () => {
	// 22:30 UTC is already the next day in Bratislava.
	expect(
		reviewSentLink({ id: 'p-1', scheduled_at: '2026-12-17T22:30:00Z' }, 'Europe/Bratislava')
	).toEqual({ href: '/calendar?date=2026-12-17&highlight=p-1', dated: true });
	expect(reviewSentLink({ id: 'p-1', scheduled_at: '2026-12-17T22:30:00Z' }, 'UTC').href).toBe(
		'/calendar?date=2026-12-17&highlight=p-1'
	);
});

it('links an undated post to the posts waiting for approval', () => {
	expect(reviewSentLink({ id: 'p-2' }, 'UTC')).toEqual({
		href: '/publications?tab=pending',
		dated: false
	});
	expect(reviewSentLink({ id: 'p-2', scheduled_at: null }, 'UTC').dated).toBe(false);
});

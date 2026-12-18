import { describe, expect, it } from 'vitest';
import {
	channelCode,
	isDraftStatus,
	overviewStatus,
	overviewStatusScope,
	overviewStatuses
} from './overview-status';

describe('overviewStatus', () => {
	it('follows the delivery status first', () => {
		expect(overviewStatus({ status: 'published', review_state: 'approved' })).toBe('published');
		expect(overviewStatus({ status: 'failed' })).toBe('failed');
		expect(overviewStatus({ status: 'scheduled', review_state: 'approved' })).toBe('scheduled');
		expect(overviewStatus({ status: 'publishing' })).toBe('scheduled');
		expect(overviewStatus({ status: 'ready', scheduled_at: '2026-12-12T10:00:00Z' })).toBe(
			'scheduled'
		);
	});

	it('splits unscheduled posts by review state', () => {
		expect(overviewStatus({ status: 'draft' })).toBe('draft');
		expect(overviewStatus({ status: 'ready' })).toBe('draft');
		expect(overviewStatus({ status: 'draft', review_state: '' })).toBe('draft');
		expect(overviewStatus({ status: 'draft', review_state: 'pending' })).toBe('pending');
		expect(overviewStatus({ status: 'draft', review_state: 'needs_review' })).toBe('pending');
		expect(overviewStatus({ status: 'draft', review_state: 'approved' })).toBe('approved');
		expect(overviewStatus({ status: 'draft', review_state: 'changes_requested' })).toBe('changes');
		expect(overviewStatus({ status: 'draft', review_state: 'rejected' })).toBe('rejected');
	});
});

describe('overviewStatusScope', () => {
	it('asks the server for exactly the posts of each status', () => {
		expect(overviewStatusScope('draft')).toEqual({
			bucket: 'draft',
			reviewStates: ['none']
		});
		expect(overviewStatusScope('pending')).toEqual({
			bucket: 'draft',
			reviewStates: ['pending', 'needs_review']
		});
		expect(overviewStatusScope('scheduled')).toEqual({ bucket: 'scheduled' });
		expect(overviewStatusScope('failed')).toEqual({ bucket: 'failed' });
	});

	it('covers every status once', () => {
		expect(new Set(overviewStatuses).size).toBe(8);
		expect(overviewStatuses.filter(isDraftStatus)).toEqual([
			'draft',
			'pending',
			'approved',
			'changes'
		]);
	});
});

describe('channelCode', () => {
	it('uses the familiar short codes and falls back to two letters', () => {
		expect(channelCode('instagram')).toBe('IG');
		expect(channelCode('Facebook')).toBe('FB');
		expect(channelCode('someplatform')).toBe('SO');
	});
});

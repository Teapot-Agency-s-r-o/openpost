/** What happens when the first-comment switch is flipped. */
export type FirstCommentSwitch = 'turn-on' | 'turn-off' | 'confirm-loss';

/**
 * Turning the switch off drops the comment, so text that would be lost needs a confirmation
 * first. An empty (or blank) comment goes without asking.
 */
export function firstCommentSwitchStep(next: boolean, text: string): FirstCommentSwitch {
	if (next) return 'turn-on';
	return text.trim() === '' ? 'turn-off' : 'confirm-loss';
}

/** A post that already carries a first comment opens with the switch on. */
export function firstCommentStartsOn(text: string): boolean {
	return text !== '';
}

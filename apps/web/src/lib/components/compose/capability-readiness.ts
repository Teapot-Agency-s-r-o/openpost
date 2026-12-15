import type { components } from '#lib/api/types.js';

type ResolvedAccountCapability = components['schemas']['ResolvedAccountCapability'];

/**
 * Readiness stays usable while a background resolve refreshes it.
 * The previous answer remains valid for the same accounts; only a missing
 * answer or a failed refresh should block publishing and hide requirements.
 */
export function hasUsableCapabilities(
	selectedAccountIds: readonly string[],
	resolvedCapabilities: Record<string, Partial<ResolvedAccountCapability>>,
	resolveError: string
): boolean {
	if (resolveError || selectedAccountIds.length === 0) return false;
	return selectedAccountIds.every((accountID) => Boolean(resolvedCapabilities[accountID]));
}

/**
 * A resolve may finish after the composer moved on. Its provider work still
 * warms the cache, but its answer must never replace newer state.
 */
export function capabilityResponseApplies(params: {
	requestSequence: number;
	currentRequestSequence: number;
	requestedSnapshot: string;
	currentSnapshot: string;
}): boolean {
	return (
		params.requestSequence === params.currentRequestSequence &&
		params.requestedSnapshot === params.currentSnapshot
	);
}

/** A submit decision needs an answer that was applied for the current state. */
export function capabilityResolutionIsFresh(
	appliedSnapshot: string,
	currentSnapshot: string,
	resolveError: string
): boolean {
	return resolveError === '' && appliedSnapshot === currentSnapshot;
}

interface DefaultFormatCandidate {
	compatible?: boolean;
	format_selection_required?: boolean;
	output_profile?: string;
	available_formats?: ReadonlyArray<{ output_profile: string; compatible: boolean }> | null;
	issues?: ReadonlyArray<{ code: string; severity: string }> | null;
}

/**
 * Where the author may pick the post type (Instagram feed or Reel, Facebook photo or
 * Reel...) the server asks for a choice until one is made. The answer already names the
 * platform's default for this content, so the default counts as chosen: the author is
 * asked for nothing and changes the format only for something else. Nothing is stored
 * as an explicit choice, so the format keeps following the media if it changes.
 */
export function acceptDefaultFormat<T extends DefaultFormatCandidate>(capability: T): T {
	const fits = (capability.available_formats ?? []).some(
		(format) => format.output_profile === capability.output_profile && format.compatible
	);
	if (!capability.format_selection_required || !capability.output_profile || !fits) {
		return capability;
	}
	const issues = (capability.issues ?? []).filter(
		(issue) => issue.code !== 'format_selection_required'
	);
	return {
		...capability,
		format_selection_required: false,
		issues,
		compatible: !issues.some((issue) => issue.severity === 'error')
	} as T;
}

type ReadinessNotice = { quiet: boolean; reason: string };

/**
 * One blocker that stops both publishing now and scheduling is one problem.
 * Say it once; name the operation only when the two answers differ.
 */
export function readinessNoticeMessages(
	immediate: ReadinessNotice,
	scheduled: ReadinessNotice,
	label: {
		publishNow: (reason: string) => string;
		schedule: (reason: string) => string;
	}
): string[] {
	if (!immediate.quiet && !scheduled.quiet && immediate.reason === scheduled.reason) {
		return [immediate.reason];
	}
	return [
		...(immediate.quiet ? [] : [label.publishNow(immediate.reason)]),
		...(scheduled.quiet ? [] : [label.schedule(scheduled.reason)])
	];
}

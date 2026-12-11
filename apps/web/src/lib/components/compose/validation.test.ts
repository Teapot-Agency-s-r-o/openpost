import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { composerIssues } from './validation';

describe('composerIssues', () => {
	it('words the missing format problem with the interface language, not the server text', () => {
		const issues = composerIssues(
			[],
			[
				{
					code: 'format_selection_required',
					severity: 'error',
					message: 'English text from the server',
					fallback_message: 'English text from the server',
					provider: 'instagram',
					field: 'output_profile'
				}
			]
		);
		expect(issues).toHaveLength(1);
		expect(issues[0].message).toBe(m.compose_issue_format_required({ platform: 'Instagram' }));
	});
});

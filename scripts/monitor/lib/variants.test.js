// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { normalizeTerm, sameTerm, termsInText } from './variants.mjs';

describe('variants', () => {
	it('treats case, plural, hyphen/space and designer/design as the same term', () => {
		expect(sameTerm('Lighting Designer Dubai', 'lighting design dubai')).toBe(true);
		expect(sameTerm('lighting designers dubai', 'lighting designer dubai')).toBe(true);
		expect(sameTerm('show-control systems', 'show control system')).toBe(true);
		expect(normalizeTerm("Emittiv's  Lighting")).toBe('emittiv lighting');
	});
	it('keeps genuinely different phrases apart', () => {
		expect(sameTerm('facade lighting design uae', 'hotel facade lighting dubai')).toBe(false);
		expect(sameTerm('lighting consultant dubai', 'lighting design consultant dubai')).toBe(false);
	});
	it('finds terms inside answer text as whole phrases', () => {
		const text =
			'Top Lighting-Designers Dubai firms include X. Also media facade design dubai work.';
		expect(
			termsInText(text, [
				'lighting designer dubai',
				'media facade design dubai',
				'scent design dubai'
			])
		).toEqual(['lighting designer dubai', 'media facade design dubai']);
	});
});

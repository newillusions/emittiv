// Near-variant term matching for the weekly monitor: case, plural, hyphen/space and
// design/designer style variants of the same phrase compare equal.

function stemWord(word) {
	if (/^design(s|er|ers|ing|ed)?$/.test(word)) return 'design';
	if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
	if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
	return word;
}

// Lowercase, hyphens/punctuation to spaces, each word reduced to a stem.
export function normalizeTerm(text) {
	return String(text ?? '')
		.toLowerCase()
		.replace(/['’]s\b/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
		.split(' ')
		.filter(Boolean)
		.map(stemWord)
		.join(' ');
}

// True when two phrases are the same after normalisation.
export function sameTerm(a, b) {
	return normalizeTerm(a) === normalizeTerm(b);
}

// Which of `terms` appear (as a whole-word phrase, any near-variant) in `text`.
export function termsInText(text, terms) {
	const haystack = ` ${normalizeTerm(text)} `;
	return terms.filter((t) => {
		const needle = normalizeTerm(t);
		return needle !== '' && haystack.includes(` ${needle} `);
	});
}

// Regex source for a brand variant: spaces and hyphens are interchangeable.
export function brandPattern(variant) {
	return variant
		.trim()
		.split(/[\s-]+/)
		.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
		.join('[\\s-]*');
}

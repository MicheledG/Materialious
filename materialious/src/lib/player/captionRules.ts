// Caption rules: which caption track a video gets when it loads, per profile.
// Pure (no stores, no DOM) so it is unit tested with `node --test`.
// The stored JSON shape is documented in docs/CAPTIONS.md; the native app reads
// the same keyValue key (`captionRules`).

export type CaptionAction = 'off' | 'uploaded' | 'auto' | 'translate';

export interface CaptionRule {
	/** Spoken language of the video (ISO 639-1, `it`) or `*` for any. */
	match: string;
	action: CaptionAction;
	/** Language of the caption to show. Not used by `off`. */
	lang?: string;
}

export interface CaptionRules {
	v: 1;
	rules: CaptionRule[];
}

export const defaultCaptionRules: CaptionRules = {
	v: 1,
	rules: [
		{ match: 'it', action: 'off' },
		{ match: '*', action: 'uploaded', lang: 'en' }
	]
};

const actions: readonly CaptionAction[] = ['off', 'uploaded', 'auto', 'translate'];

/** Reads whatever was stored; anything unusable falls back to the defaults. */
export function normalizeCaptionRules(raw: unknown): CaptionRules {
	let value = raw;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return structuredClone(defaultCaptionRules);
		}
	}
	if (!value || typeof value !== 'object') return structuredClone(defaultCaptionRules);
	const list = (value as { rules?: unknown }).rules;
	if (!Array.isArray(list)) return structuredClone(defaultCaptionRules);

	const rules: CaptionRule[] = [];
	for (const item of list) {
		if (!item || typeof item !== 'object') continue;
		const { match, action, lang } = item as Record<string, unknown>;
		if (typeof match !== 'string' || !actions.includes(action as CaptionAction)) continue;
		const rule: CaptionRule = {
			match: match === '*' ? '*' : languageOf(match),
			action: action as CaptionAction
		};
		if (rule.action !== 'off') {
			if (typeof lang !== 'string' || !lang) continue;
			rule.lang = languageOf(lang);
		}
		rules.push(rule);
	}
	return { v: 1, rules };
}

/** `en-US` and `a.en` and `EN` all become `en`. */
export function languageOf(code: string): string {
	return code.trim().toLowerCase().replace(/^a\./, '').split(/[-_]/)[0];
}

export interface RuleTrack {
	url: string;
	label: string;
	language_code: string;
}

/** An automatic speech recognition track, as YouTube and Invidious name them. */
export function isAutoTrack(track: RuleTrack): boolean {
	return (
		/[?&]kind=asr\b/.test(track.url) ||
		/auto-?generated|automatic|generate? automaticamente|\bauto\b/i.test(track.label)
	);
}

/**
 * The language spoken in the video. A video with several audio tracks (automatic
 * dubbing) also has automatic captions for each dub, so the original audio
 * track's language comes first; then the automatic track's language (the speech
 * YouTube recognised); then the only caption track's.
 */
export function spokenLanguage(
	tracks: readonly RuleTrack[],
	audioLanguage?: string
): string | undefined {
	if (audioLanguage && audioLanguage !== 'und' && /^[a-z]{2,3}([-_]|$)/i.test(audioLanguage))
		return languageOf(audioLanguage);
	const auto = tracks.find(isAutoTrack);
	if (auto) return languageOf(auto.language_code);
	if (tracks.length === 1) return languageOf(tracks[0].language_code);
	return undefined;
}

export type CaptionDecision =
	| { kind: 'off' }
	| { kind: 'track'; track: RuleTrack }
	| { kind: 'translate'; track: RuleTrack; lang: string };

/** First matching rule wins; no rule, or nothing it asks for exists: no captions. */
export function decideCaptions(
	rules: CaptionRules,
	tracks: readonly RuleTrack[],
	spoken: string | undefined = spokenLanguage(tracks)
): CaptionDecision {
	const rule = rules.rules.find((item) => item.match === '*' || item.match === spoken);
	if (!rule || rule.action === 'off' || !rule.lang) return { kind: 'off' };

	const lang = rule.lang;
	const inLang = tracks.filter((track) => languageOf(track.language_code) === lang);
	const uploaded = inLang.find((track) => !isAutoTrack(track));
	const auto = inLang.find(isAutoTrack);

	if (rule.action === 'uploaded' || rule.action === 'auto') {
		const found = rule.action === 'uploaded' ? (uploaded ?? auto) : (auto ?? uploaded);
		return found ? { kind: 'track', track: found } : { kind: 'off' };
	}

	// Translation: an existing caption in that language beats a machine translation.
	if (uploaded ?? auto) return { kind: 'track', track: (uploaded ?? auto)! };
	const source = tracks.find(isAutoTrack) ?? tracks[0];
	return source ? { kind: 'translate', track: source, lang } : { kind: 'off' };
}

/** The URL of a caption track translated to `lang`. */
export function translatedUrl(url: string, lang: string): string {
	const parsed = new URL(url, 'https://captions.invalid');
	parsed.searchParams.set('tlang', lang);
	return url.startsWith('http') ? parsed.toString() : `${parsed.pathname}${parsed.search}`;
}

/**
 * The track to offer when the viewer switches captions on although the rule
 * says off: what the matching rule asks for if it shows a track, else a track
 * in the language spoken (an uploaded one first, so an Italian video offers
 * Italian captions, never a machine translation nobody asked for), else what
 * another rule that is on asks for, else the first track.
 */
export function pickTrack(
	rules: CaptionRules,
	tracks: readonly RuleTrack[],
	spoken: string | undefined = spokenLanguage(tracks)
): RuleTrack | undefined {
	const matching = decideCaptions(rules, tracks, spoken);
	if (matching.kind === 'track') return matching.track;
	if (spoken) {
		const own = tracks.filter((track) => languageOf(track.language_code) === spoken);
		const found = own.find((track) => !isAutoTrack(track)) ?? own[0];
		if (found) return found;
	}
	for (const rule of rules.rules) {
		if (rule.action === 'off') continue;
		const decision = decideCaptions({ v: 1, rules: [{ ...rule, match: '*' }] }, tracks, spoken);
		if (decision.kind === 'track') return decision.track;
	}
	return tracks[0];
}

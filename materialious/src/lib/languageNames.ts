// Language and region names in the reader's language. Chromium 69 (the TV) has no
// Intl.DisplayNames: the name the caller already has stays. Pure, runs under `node --test`.
import { isAutoTrack, type RuleTrack } from './player/captionRules';

type Translate = (key: string, options?: Record<string, unknown>) => string;

function displayName(
	type: 'language' | 'region',
	code: string,
	locale: string | undefined
): string | undefined {
	if (typeof Intl.DisplayNames !== 'function' || !code) return undefined;
	try {
		const name = new Intl.DisplayNames([locale ?? 'en'], { type, fallback: 'none' }).of(code);
		return name && name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
	} catch {
		// Not a code Intl knows the shape of.
		return undefined;
	}
}

export function languageName(code: string, locale: string | undefined, fallback: string): string {
	return displayName('language', code, locale) ?? fallback;
}

export function regionName(code: string, locale: string | undefined, fallback: string): string {
	return displayName('region', code, locale) ?? fallback;
}

/** A caption track's name; YouTube words its own in English. */
export function captionName(track: RuleTrack, locale: string | undefined, t: Translate): string {
	const name = displayName('language', track.language_code, locale);
	if (!name) return track.label;
	// "English - Commentary": what tells two tracks of one language apart stays.
	const at = track.label.indexOf(' - ');
	const full = at === -1 ? name : `${name}${track.label.slice(at)}`;
	return isAutoTrack(track)
		? t('player.autoCaption', { language: full, interpolation: { escapeValue: false } })
		: full;
}

/** An audio track's name: its language, and whether it is the original or a description. */
export function audioName(
	language: string,
	label: string | null | undefined,
	locale: string | undefined,
	fallback: string,
	t: Translate
): string {
	const parts = [languageName(language, locale, fallback)];
	if (/\boriginal\b/i.test(label ?? '')) parts.push(`(${t('player.originalAudio')})`);
	if (/descripti/i.test(label ?? '')) parts.push(`(${t('player.describedAudio')})`);
	return parts.join(' ');
}

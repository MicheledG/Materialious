import { ageOfText } from './feed/engine/age';

const DAY = 86_400_000;
const UNITS: [number, Intl.RelativeTimeFormatUnit][] = [
	[365 * DAY, 'year'],
	[30 * DAY, 'month'],
	[7 * DAY, 'week'],
	[DAY, 'day'],
	[3_600_000, 'hour'],
	[60_000, 'minute'],
	[1000, 'second']
];

/** "3 weeks ago" in the reader's language, in whole units as YouTube counts them. */
export function agoText(milliseconds: number, locale?: string): string {
	const [size, unit] = UNITS.find(([size]) => milliseconds >= size) ?? [1000, 'second'];
	const count = Math.max(1, Math.floor(milliseconds / size));
	return new Intl.RelativeTimeFormat(locale, { numeric: 'always' }).format(-count, unit);
}

/** The server's English "2 days ago" in the reader's language; "(edited)" and other text stay. */
export function translatedAge(text: string, locale?: string): string {
	const age = ageOfText(text);
	return age === null ? text : text.replace(/^.*\bago\b/i, agoText(age, locale));
}

/** When a listed video came out, or will: from its date, or from the words a list gives in its place. */
export function videoAge(video: object, locale?: string, now = Date.now()): string {
	const { published, publishedText } = video as { published?: unknown; publishedText?: unknown };
	const at =
		typeof published === 'string'
			? Date.parse(published)
			: typeof published === 'number'
				? published * 1000
				: 0;
	if (at > now)
		return new Date(at).toLocaleString(locale, {
			day: 'numeric',
			month: 'short',
			hour: 'numeric',
			minute: '2-digit'
		});
	if (at > 0) return agoText(now - at, locale);
	return typeof publishedText === 'string' ? translatedAge(publishedText, locale) : '';
}

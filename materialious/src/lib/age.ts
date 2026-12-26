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

type Translate = (key: string, options?: Record<string, unknown>) => string;

const LEADS: Record<string, string> = {
	'scheduled for': 'newUi.scheduledFor',
	premieres: 'newUi.premieresOn',
	premiered: 'newUi.premieredOn',
	'streamed live on': 'newUi.streamedLiveOn'
};

/** "Premiered Mar 3, 2024" in the reader's words; anything but a lead and a date stays. */
export function datedText(text: string, locale: string | undefined, t: Translate): string {
	const match = /^(scheduled for|premieres|premiered|streamed live on)\s+(.+)$/i.exec(text);
	if (!match) return text;
	const [, lead, date] = match;
	// Date.parse reads a date into almost anything with a number in it: a year is asked for.
	const at = /\b\d{4}\b|\d+\/\d+\/\d+/.test(date) ? Date.parse(date) : NaN;
	if (Number.isNaN(at)) return text;
	const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
	if (/\d:\d\d/.test(date)) Object.assign(options, { hour: 'numeric', minute: '2-digit' });
	return t(LEADS[lead.toLowerCase()], {
		date: new Intl.DateTimeFormat(locale, options).format(at),
		interpolation: { escapeValue: false }
	});
}

/**
 * The server's English "2 days ago" in the reader's language; "(edited)" and other text stay.
 * With `t`, the words before a date ("Premiered ...") are translated too.
 */
export function translatedAge(text: string, locale?: string, t?: Translate): string {
	const age = ageOfText(text);
	if (age !== null) return text.replace(/^.*\bago\b/i, agoText(age, locale));
	return t ? datedText(text, locale, t) : text;
}

/** "Scheduled for 27 Dec, 21:00" in the reader's words. */
export function scheduledText(at: number, locale: string | undefined, t: Translate): string {
	return t('newUi.scheduledFor', {
		date: new Date(at).toLocaleString(locale, {
			day: 'numeric',
			month: 'short',
			hour: 'numeric',
			minute: '2-digit'
		}),
		interpolation: { escapeValue: false }
	});
}

/** When a listed video came out, or will: from its date, or from the words a list gives in its place. */
export function videoAge(video: object, locale?: string, now = Date.now(), t?: Translate): string {
	const { published, publishedText, isUpcoming } = video as {
		published?: unknown;
		publishedText?: unknown;
		isUpcoming?: unknown;
	};
	const at =
		typeof published === 'string'
			? Date.parse(published)
			: typeof published === 'number'
				? published * 1000
				: 0;
	// An overdue start is still a schedule, not an age.
	if (isUpcoming === true && at > 0 && t) return scheduledText(at, locale, t);
	if (at > now)
		return new Date(at).toLocaleString(locale, {
			day: 'numeric',
			month: 'short',
			hour: 'numeric',
			minute: '2-digit'
		});
	if (at > 0) return agoText(now - at, locale);
	return typeof publishedText === 'string' ? translatedAge(publishedText, locale, t) : '';
}

import humanNumber from 'human-number';

export function extractNumber(input: string): number {
	const digits = input.replace(/\D+/g, '');
	return digits === '' ? NaN : Number(digits);
}

export function numberWithCommas(number: number, locale?: string) {
	if (typeof number === 'undefined') return;
	return number.toLocaleString(locale, { useGrouping: 'always' } as Intl.NumberFormatOptions);
}

let countLocale = 'en';

/** The interface's language, which counts follow; i18n sets it with the language. */
export function setCountLocale(locale: string): void {
	countLocale = locale;
}

export function cleanNumber(number: number): string {
	return humanNumber(number, countLocale);
}

export function videoLength(lengthSeconds: number): string {
	const hours = Math.floor(lengthSeconds / 3600);
	let minutes: number | string = Math.floor((lengthSeconds % 3600) / 60);
	let seconds: number | string = Math.round(lengthSeconds % 60);

	if (seconds === 60) {
		seconds = 0;
		minutes = Number(minutes) + 1;
	}

	if (minutes < 10) {
		minutes = `0${minutes}`;
	}

	if (seconds < 10) {
		seconds = `0${seconds}`;
	}

	if (hours !== 0) {
		return `${hours}:${minutes}:${seconds}`;
	} else {
		return `${minutes}:${seconds}`;
	}
}

/**
 * "1.2K views" from a count text. Invidious and YouTube.js already put the word in the text
 * ("250K views"), so the suffix is added only when the text does not end in a word already.
 */
export function viewsLabel(text: string | number | undefined, suffix: string): string {
	const value = `${text ?? ''}`.trim();
	if (value === '') return '';
	return /\p{L}{4,}\s*$/u.test(value) ? value : `${value} ${suffix}`;
}

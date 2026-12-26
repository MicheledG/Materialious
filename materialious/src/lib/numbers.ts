import humanNumber from 'human-number';

const SCALE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/** The number in a count text, "1,234 views" or "15.8M subscribers"; NaN when it has none. */
export function extractNumber(input: string): number {
	const short = /(\d[\d.,]*)\s?([KMBT])(?![\p{L}\d])/iu.exec(input);
	if (short) {
		// A mark followed by exactly three digits groups them; any other is the decimal mark.
		const figure = short[1].replace(/[.,](?=\d{3}(?!\d))/g, '').replace(',', '.');
		return Math.round(Number(figure) * SCALE[short[2].toUpperCase()]);
	}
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
	// Round first: rounding the seconds alone would print a 60th minute or second.
	const total = Math.round(lengthSeconds);
	const hours = Math.floor(total / 3600);
	const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
	const seconds = String(total % 60).padStart(2, '0');

	return hours !== 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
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

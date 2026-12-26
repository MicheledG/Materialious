// A video's count, read from the shapes the lists give it ("81K views", "1.2K watching", "1.2M",
// a bare number) so it can be worded in the reader's language. Pure, runs under `node --test`.
import { cleanNumber } from './numbers';

export type Count = { kind: 'views' | 'watching' | 'waiting' | 'none'; value: number };

type Translate = (key: string, options?: Record<string, unknown>) => string;

const COUNT = /^\s*(?:(no)\s+views?|([\d.,]*\d\s*[kmb]?)(?:\s+(views?|watching|waiting))?)\s*$/i;
const SIZES: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

/** YouTube's "1.26M" or "1,234" as a number, or `undefined` when the text is not one. */
export function countValue(text: string): number | undefined {
	const match = /^\s*(?:(\d+(?:\.\d+)?)\s*([kmb])|(\d+(?:,\d{3})*))\s*$/i.exec(text);
	if (!match) return undefined;
	const [, short, size, whole] = match;
	return short
		? Math.round(Number(short) * SIZES[size.toLowerCase()])
		: Number(whole.replaceAll(',', ''));
}

/** `undefined` when there is no count, or the text is not one. */
export function countText(video: object): Count | undefined {
	const { viewCountText, viewCount, liveNow } = video as {
		viewCountText?: unknown;
		viewCount?: unknown;
		liveNow?: unknown;
	};
	// A live's bare number counts who is watching.
	const plain = liveNow === true ? 'watching' : 'views';
	if (typeof viewCountText === 'string' && viewCountText.trim() !== '') {
		const match = COUNT.exec(viewCountText);
		if (!match) return undefined;
		const [, none, digits, word = plain] = match;
		if (none) return { kind: 'none', value: 0 };
		const value = countValue(digits);
		if (value === undefined) return undefined;
		const kind = word.toLowerCase();
		return { kind: kind === 'watching' || kind === 'waiting' ? kind : 'views', value };
	}
	// Lists that do not know the count say 0.
	if (typeof viewCount !== 'number' || !(viewCount > 0)) return undefined;
	return { kind: plain, value: viewCount };
}

/** `shown` is the number as the interface writes it. */
export function countWords(kind: Count['kind'], shown: string, t: Translate): string {
	if (kind === 'none') return t('newUi.noViews');
	if (kind === 'waiting') return t('newUi.waitingCount', { n: shown });
	if (kind === 'watching')
		return shown === '1'
			? t('newUi.oneWatching', { n: shown })
			: t('newUi.watchingCount', { n: shown });
	return shown === '1' ? t('newUi.oneView') : t('tv.viewCount', { n: shown });
}

/** A card's count line; `bare` leaves the words out. Text that is not a count stays as it is. */
export function countLine(video: object, t: Translate, bare = false): string {
	const count = countText(video);
	if (count) {
		const shown = cleanNumber(count.value);
		return bare ? shown : countWords(count.kind, shown, t);
	}
	const text = (video as { viewCountText?: unknown }).viewCountText;
	return typeof text === 'string' ? text : '';
}

/** Text that keeps to one line: where a card is too narrow for the count and the age, the age goes whole on the next. */
export const unbroken = (text: string): string => text.replaceAll(' ', '\u00a0');

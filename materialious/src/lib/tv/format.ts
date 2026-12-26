// Words for a card's meta line, taken from the UI locale so views and age never
// mix two languages. Kept apart from items.ts, which stays free of the app's stores.
import dayjs from 'dayjs';
import '#lib/time';
import { datedText, scheduledText } from '#lib/age';
import { countWords } from '#lib/countText';
import { ageOfText } from '#lib/feed/engine/age';
import { get } from 'svelte/store';
import { _, locale } from '#lib/i18n/index';
import type { TvFormat } from './items';

export const localeFormat: TvFormat = {
	views: (count) => countWords('views', count, get(_)),
	watching: (count) => countWords('watching', count, get(_)),
	waiting: (count) => countWords('waiting', count, get(_)),
	none: () => get(_)('newUi.noViews'),
	dated: (text) => datedText(text, get(locale), get(_)),
	scheduled: (epochSeconds) => scheduledText(epochSeconds * 1000, get(locale), get(_)),
	videos: (count) => get(_)('tv.videoCount', { n: count }),
	subscribers: (count) => `${count} ${get(_)('subscribers')}`,
	decimal: () => ((1.5).toLocaleString(get(locale) ?? 'en').indexOf(',') === -1 ? '.' : ','),
	ago: (epochSeconds, now) => dayjs(epochSeconds * 1000).from(dayjs(now))
};

/** A comment's age, which the server words in English. */
export function commentAge(text: string): string {
	const age = ageOfText(text);
	const now = Date.now();
	return age === null
		? text
		: text
				.replace(/^.*\bago\b/i, localeFormat.ago((now - age) / 1000, now))
				.replace('(edited)', `(${get(_)('newUi.edited')})`);
}

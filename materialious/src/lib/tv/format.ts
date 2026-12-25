// Words for a card's meta line, taken from the UI locale so views and age never
// mix two languages. Kept apart from items.ts, which stays free of the app's stores.
import dayjs from 'dayjs';
import '#lib/time';
import { get } from 'svelte/store';
import { _, locale } from '#lib/i18n/index';
import type { TvFormat } from './items';

export const localeFormat: TvFormat = {
	views: (count) => get(_)('tv.viewCount', { n: count }),
	videos: (count) => get(_)('tv.videoCount', { n: count }),
	subscribers: (count) => `${count} ${get(_)('subscribers')}`,
	decimal: () => ((1.5).toLocaleString(get(locale) ?? 'en').indexOf(',') === -1 ? '.' : ','),
	ago: (epochSeconds, now) => dayjs(epochSeconds * 1000).from(dayjs(now))
};

// The app loads dayjs's locale with a computed import, which a bundle cannot
// follow; these are literal, so a card's age is worded in the UI language.
const AGE_LOCALES: Record<string, () => Promise<{ default: unknown }>> = {
	ar: () => import('dayjs/locale/ar'),
	de: () => import('dayjs/locale/de'),
	es: () => import('dayjs/locale/es'),
	eu: () => import('dayjs/locale/eu'),
	hu: () => import('dayjs/locale/hu'),
	it: () => import('dayjs/locale/it'),
	ja: () => import('dayjs/locale/ja'),
	lv: () => import('dayjs/locale/lv'),
	mi: () => import('dayjs/locale/mi'),
	nl: () => import('dayjs/locale/nl'),
	'pt-br': () => import('dayjs/locale/pt-br'),
	ru: () => import('dayjs/locale/ru'),
	tr: () => import('dayjs/locale/tr'),
	'zh-cn': () => import('dayjs/locale/zh-cn'),
	'zh-tw': () => import('dayjs/locale/zh-tw'),
	'zh-hk': () => import('dayjs/locale/zh-hk')
};

export async function loadAgeLocale(): Promise<void> {
	const name = get(locale).toLowerCase();
	const load = AGE_LOCALES[name] ?? AGE_LOCALES[name.split('-')[0]];
	if (!load) return;
	try {
		dayjs.locale((await load()).default as never);
	} catch {
		// the age stays in English
	}
}

import dayjs from 'dayjs';

// Written out one by one: a bundle cannot follow an import whose path is computed.
const LOCALES: Record<string, () => Promise<{ default: unknown }>> = {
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

export async function loadDayjsLocale(locale: string): Promise<void> {
	const name = locale.toLowerCase();
	const load = LOCALES[name] ?? LOCALES[name.split('-')[0]];
	try {
		dayjs.locale(load ? ((await load()).default as never) : 'en');
	} catch {
		// Dates stay in English.
	}
}

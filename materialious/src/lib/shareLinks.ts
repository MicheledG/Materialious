export type ShareLinkType = 'invidious' | 'youtube' | 'materialious' | 'invidious redirect';

/**
 * Menu order for share links: the plain YouTube link comes first so it is the
 * primary action; every other link keeps the order its caller gave it.
 */
export function youtubeFirst<T extends { type: ShareLinkType }>(links: T[]): T[] {
	return [
		...links.filter((l) => l.type === 'youtube'),
		...links.filter((l) => l.type !== 'youtube')
	];
}

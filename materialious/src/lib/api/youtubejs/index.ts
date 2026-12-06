import { getPublicEnv } from '#lib/env';
import { normalizeContentRegion } from '#lib/regions';
import { interfaceRegionStore } from '#lib/store';
import { USER_AGENT } from 'bgutils-js/utils';
import { get } from 'svelte/store';
import Innertube, { UniversalCache } from 'youtubei.js';

let innertube: Innertube | undefined;

export async function getInnertube(): Promise<Innertube> {
	if (innertube) return innertube;

	innertube = await Innertube.create({
		fetch: fetch,
		cache: new UniversalCache(true),
		location: normalizeContentRegion(get(interfaceRegionStore)) ?? 'US',
		user_agent: USER_AGENT,
		player_id: getPublicEnv('PLAYER_ID')
	});

	return innertube;
}

/**
 * Drops the cached YouTube.js session, so the next call creates one for the
 * account that is signed in now. Used when switching profile.
 */
export function resetInnertube(): void {
	innertube = undefined;
}

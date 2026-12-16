import { getPublicEnv } from '#lib/env';
import { normalizeContentRegion } from '#lib/regions';
import { interfaceRegionStore } from '#lib/store';
import { get } from 'svelte/store';
import type Innertube from 'youtubei.js';
import { youTubeJsProxyFetch } from '#lib/player/backendRouteFetch';

let innertube: Innertube | undefined;
/** The session being made: callers that arrive meanwhile share it, since each one analyses the player script (seconds of CPU). */
let creating: Promise<Innertube> | undefined;

const WEB_USER_AGENT =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function getInnertube(): Promise<Innertube> {
	if (innertube) return Promise.resolve(innertube);
	if (!creating) {
		const request = createInnertube();
		creating = request;
		const done = () => {
			if (creating === request) creating = undefined;
		};
		request.then(done, done);
	}
	return creating;
}

async function createInnertube(): Promise<Innertube> {
	// The library is large and only the first YouTube.js call needs it.
	const { default: Innertube, UniversalCache } = await import('youtubei.js');
	innertube = await Innertube.create({
		// The session never reaches YouTube itself, which answers a browser
		// page's cross-origin requests with a refusal: every request it makes
		// is built as YouTube.js builds it and sent through this backend's
		// proxy (src/lib/player/backendRouteFetch.ts).
		fetch: youTubeJsProxyFetch,
		cache: new UniversalCache(true),
		location: normalizeContentRegion(get(interfaceRegionStore)) ?? 'US',
		// The context says WEB, so the user agent is one YouTube's web
		// player sends: it is part of every request's context, and cancels out
		// the browser's own (the session's default is randomised per session).
		user_agent: WEB_USER_AGENT,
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
	creating = undefined;
}

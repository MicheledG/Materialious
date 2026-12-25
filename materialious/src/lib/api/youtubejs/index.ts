import { getPublicEnv } from '#lib/env';
import { normalizeContentRegion } from '#lib/regions';
import { interfaceRegionStore } from '#lib/store';
import { get } from 'svelte/store';
import type Innertube from 'youtubei.js';
import { youTubeJsProxyFetch } from '#lib/player/backendRouteFetch';
import { withOriginalTitles } from './originalTitles';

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
	const { default: Innertube, Parser, UniversalCache } = await import('youtubei.js');
	// A renderer the library does not know is skipped either way; by default it also prints a class
	// written for it, pages of text for every video opened, which costs a TV more than the parsing.
	Parser.setParserErrorHandler(() => {});
	innertube = await Innertube.create({
		// The session never reaches YouTube itself, which answers a browser
		// page's cross-origin requests with a refusal: every request it makes
		// is built as YouTube.js builds it and sent through this backend's
		// proxy (src/lib/player/backendRouteFetch.ts).
		fetch: withOriginalTitles(youTubeJsProxyFetch),
		cache: new UniversalCache(true),
		location: normalizeContentRegion(get(interfaceRegionStore)) ?? 'US',
		// The context says WEB, so the user agent is one YouTube's web
		// player sends: it is part of every request's context, and cancels out
		// the browser's own (the session's default is randomised per session).
		user_agent: WEB_USER_AGENT,
		// The player script is megabytes of code that YouTube.js downloads and analyses on the main
		// thread. Only a SABR stream's address needs it (`ensurePlayer`): the feeds, search, comments
		// and a video on plain streams never do, and on a TV the analysis froze the app for seconds.
		retrieve_player: false
	});

	return innertube;
}

/**
 * The signature timestamp a `/player` request carries. It is the day (since 1970) the player script
 * was built, and without one YouTube calls every video unplayable and leaves out its metadata. A
 * session without the script says last week's: the answer's stream addresses would be of no use,
 * but its details, captions and storyboards are complete.
 */
export function signatureTimestamp(session: Innertube): number {
	return session.session.player?.signature_timestamp ?? Math.floor(Date.now() / 86_400_000) - 7;
}

const players = new WeakMap<Innertube, Promise<void>>();

/**
 * Gives the session the player script's functions (the signature timestamp, `decipher`), which a
 * SABR stream needs before its `/player` request. Made once per session; a failure is not kept.
 */
export function ensurePlayer(session: Innertube): Promise<void> {
	if (session.session.player) return Promise.resolve();
	let request = players.get(session);
	if (!request) {
		request = (async () => {
			const { Player, UniversalCache } = await import('youtubei.js');
			session.session.player = await Player.create(
				new UniversalCache(true),
				youTubeJsProxyFetch,
				undefined,
				getPublicEnv('PLAYER_ID')
			);
		})();
		players.set(session, request);
		request.catch(() => players.delete(session));
	}
	return request;
}

/**
 * Drops the cached YouTube.js session, so the next call creates one for the
 * account that is signed in now. Used when switching profile.
 */
export function resetInnertube(): void {
	innertube = undefined;
	creating = undefined;
}

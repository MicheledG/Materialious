// Where the TV interface is: a stack of screens, with one root per rail entry.
import { get, writable } from 'svelte/store';
import type { WatchSignal } from '#lib/feed/engine/signals';

export type Screen =
	| { kind: 'home' }
	| { kind: 'subs' }
	| { kind: 'channels' }
	| { kind: 'library'; tab?: 'history' | 'watchLater' | 'liked' | 'playlists' }
	| { kind: 'search'; query?: string }
	| { kind: 'channel'; id: string; name?: string }
	| { kind: 'playlists' }
	| { kind: 'playlist'; id: string; title?: string }
	| { kind: 'history' }
	| { kind: 'settings' }
	| {
			kind: 'watch';
			videoId: string;
			playlistId?: string | null;
			time?: number;
			/** When this player was taken down: another device may have moved the video since. */
			left?: number;
			/** Was paused when it was left: it waits for Play. */
			paused?: boolean;
			/** Opened from a Shorts shelf: up and down move between the clips. */
			short?: boolean;
			/** The clips of the Shorts shelf this one was opened from, in order. */
			shortIds?: string[];
			/** The videos this one replaced, oldest first: what Previous goes back to. */
			played?: Played[];
	  };

export type Played = {
	videoId: string;
	playlistId?: string | null;
	short?: boolean;
	shortIds?: string[];
};

export type Entry = Screen & {
	uid: number;
	returnFocus?: HTMLElement | null;
	/** A watch kept while the screen is under another one; `recorded` once it counted. */
	watch?: { signal: WatchSignal; cancel: () => void; recorded: boolean };
};

let counter = 0;

export const stack = writable<Entry[]>([{ kind: 'home', uid: ++counter }]);
export const overlay = writable<null | 'profiles'>(null);
export const toast = writable<string | null>(null);

/** The card whose actions menu is open (long press on a card, or the remote's menu key). */
export const cardMenu = writable<import('./items').TvItem | null>(null);

/** The card that menu belongs to: its actions focus it before leaving, so Back returns there. */
export const cardMenuOpener: { element: HTMLElement | null } = { element: null };

/** Counts retried loads that have settled: what replaced the Retry button needs focus. */
export const settled = writable(0);

/** The item each card on screen shows, for the actions menu. */
export const cardItems = new WeakMap<Element, import('./items').TvItem>();

/** The video the actions menu just removed from the watch history; an object, so the same one twice is told twice. */
export const removedHistory = writable<{ id: string } | null>(null);

/** A video the actions menu just took out of Watch later, Liked or a playlist. */
export const removedFromList = writable<{ listId: string; indexId: string } | null>(null);

/** A channel just unsubscribed from, so the lists showing it can drop it. */
export const unsubscribed = writable<{ id: string; name: string } | null>(null);

/** The last subscription change made in the player, for the channel page under it. */
export const subscriptionChange = writable<{ id: string; subscribed: boolean } | null>(null);

/** Set by the root layout when the app is opened on a watch address. */
export const bootTarget = { video: null as null | { videoId: string; playlistId?: string | null } };

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function showToast(message: string, milliseconds = 2600): void {
	toast.set(message);
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => toast.set(null), milliseconds);
}

function top(list: Entry[]): Entry | undefined {
	return list[list.length - 1];
}

export function currentScreen(): Entry | undefined {
	return top(get(stack));
}

/** A rail destination: the stack restarts from it. */
export function setRoot(screen: Screen): void {
	stack.set([{ ...screen, uid: ++counter }]);
}

export function push(screen: Screen): void {
	const list = get(stack);
	const current = top(list);
	if (current) current.returnFocus = document.activeElement as HTMLElement | null;
	stack.set([...list, { ...screen, uid: ++counter }]);
}

export function replaceTop(screen: Screen): void {
	const list = get(stack);
	stack.set([...list.slice(0, -1), { ...screen, uid: ++counter }]);
}

/** Leaves the top screen. False when it was the only one. */
export function pop(): boolean {
	const list = get(stack);
	if (list.length < 2) return false;
	stack.set(list.slice(0, -1));
	return true;
}

const waiting = new Set<() => void>();

/**
 * Runs at once what waits for a screen to leave the stack. Called before the profile changes, which
 * would have it written to the next viewer's storage, and when the app goes to the background.
 */
export function flushGone(): void {
	for (const run of [...waiting]) run();
}

/** Runs once the screen leaves the stack, at once if it already has. Returns the way to cancel. */
export function whenGone(uid: number, run: () => void): () => void {
	const there = (list: Entry[]) => list.some((entry) => entry.uid === uid);
	if (!there(get(stack))) {
		run();
		return () => {};
	}
	const cancel = () => {
		waiting.delete(finish);
		release();
	};
	const finish = () => {
		cancel();
		run();
	};
	waiting.add(finish);
	const release = stack.subscribe((list) => {
		if (!there(list)) finish();
	});
	return cancel;
}

/** Opens a video; from a video it replaces, so Back does not walk through every autoplay. */
export function openVideo(
	videoId: string,
	playlistId?: string | null,
	time?: number,
	short?: boolean,
	shortIds?: string[]
): void {
	const current = currentScreen();
	const screen: Screen = { kind: 'watch', videoId, playlistId, time, short };
	if (short)
		screen.shortIds = shortIds ?? (current?.kind === 'watch' ? current.shortIds : undefined);
	if (current?.kind !== 'watch') return push(screen);
	const played = current.played ?? [];
	const left: Played = {
		videoId: current.videoId,
		playlistId: current.playlistId,
		short: current.short,
		shortIds: current.shortIds
	};
	replaceTop({
		...screen,
		played: current.videoId === videoId ? played : [...played, left].slice(-50)
	});
}

/** The video on screen built again from [time], as the same visit: its place, its list and what was watched stay. */
export function reopenVideo(
	time: number | undefined,
	watch: Entry['watch'],
	paused = false,
	left?: number
): void {
	const current = currentScreen();
	if (current?.kind !== 'watch') return;
	const list = get(stack);
	stack.set([...list.slice(0, -1), { ...current, time, watch, paused, left, uid: ++counter }]);
}

/** Back to the video this one replaced; it is taken off the list, not added again. */
export function openPrevious(): void {
	const current = currentScreen();
	if (current?.kind !== 'watch' || !current.played?.length) return;
	replaceTop({
		kind: 'watch',
		...current.played[current.played.length - 1],
		played: current.played.slice(0, -1)
	});
}

/**
 * Maps an address of the routed app (a link, a `goto`) onto a screen. The
 * player and the shared components still navigate by address; this is where it
 * lands.
 */
export function openAddress(pathname: string, search: URLSearchParams): boolean {
	const watch = pathname.match(/^\/(?:watch|tv)\/([^/]+)/);
	if (watch) {
		const time = Number(search.get('time') ?? search.get('t'));
		openVideo(
			watch[1],
			search.get('playlist'),
			Number.isFinite(time) && time > 0 ? time : undefined
		);
		return true;
	}
	const channel = pathname.match(/^\/channel\/([^/]+)/);
	if (channel) {
		push({ kind: 'channel', id: channel[1] });
		return true;
	}
	const playlist = pathname.match(/^\/playlist\/([^/]+)/);
	if (playlist) {
		push({ kind: 'playlist', id: playlist[1] });
		return true;
	}
	const query = pathname.match(/^\/search\/([^/]+)/);
	if (query) {
		setRoot({ kind: 'search', query: decodeURIComponent(query[1]) });
		return true;
	}
	if (pathname === '/' || pathname === '') {
		setRoot({ kind: 'home' });
		return true;
	}
	return false;
}

// Back and key handlers, last registered first. A component that takes a key
// from the app (a menu that Back closes, the player) registers while it is there.
const backHandlers: (() => boolean)[] = [];
const keyHandlers: ((event: KeyboardEvent, key: import('./keys').TvKey) => boolean)[] = [];

export function registerBack(handler: () => boolean): () => void {
	backHandlers.push(handler);
	return () => {
		const index = backHandlers.indexOf(handler);
		if (index !== -1) backHandlers.splice(index, 1);
	};
}

export function runBack(): boolean {
	for (let index = backHandlers.length - 1; index >= 0; index--) {
		if (backHandlers[index]()) return true;
	}
	return false;
}

export function registerKeys(
	handler: (event: KeyboardEvent, key: import('./keys').TvKey) => boolean
): () => void {
	keyHandlers.push(handler);
	return () => {
		const index = keyHandlers.indexOf(handler);
		if (index !== -1) keyHandlers.splice(index, 1);
	};
}

export function offerKey(event: KeyboardEvent, key: import('./keys').TvKey): boolean {
	for (let index = keyHandlers.length - 1; index >= 0; index--) {
		if (keyHandlers[index](event, key)) return true;
	}
	return false;
}

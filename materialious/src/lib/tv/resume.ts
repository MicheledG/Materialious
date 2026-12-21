// Coming back to the app: from the TV's app bar or Smart Hub after it sat in the background, or
// from standby. The page is still the one that was left, with the feeds it had then; the screens
// that show a feed ask `watchResume` to be told, and refresh when what they hold is old.
// No imports, so it is unit tested with `node --test`.

/** A feed older than this is refreshed when the app comes back. */
export const STALE_AFTER_MS = 10 * 60 * 1000;

/** The page's clock stopped this long between two ticks: the set was asleep. */
const SLEEP_GAP_MS = 60 * 1000;
const TICK_MS = 15 * 1000;
/** Several signals announce one return (visibility, focus, a page show): they count once. */
const SIGNAL_SPACING_MS = 2000;

export function isStale(loadedAt: number, now: number, maxAge = STALE_AFTER_MS): boolean {
	return loadedAt <= 0 || now - loadedAt >= maxAge;
}

/** The share of `after` that `before` did not hold: 0 for the same list, 1 for an unrelated one. */
export function changedShare(before: readonly string[], after: readonly string[]): number {
	if (after.length === 0) return 0;
	const known = new Set(before);
	let fresh = 0;
	for (const id of after) if (!known.has(id)) fresh++;
	return fresh / after.length;
}

/** More than this much new in the first row, and the screen starts over from the top. */
export const RESET_SHARE = 0.5;
/** A card this far along its row, or any card below the first row, is somewhere the viewer went. */
export const DEEP_INDEX = 4;

export type Placement = 'keep' | 'top';

/**
 * Where the viewer ends up after a refresh. Someone deep in a row keeps their card (quietly: the
 * lists change around it and focus does not move) unless the front of the screen is mostly new,
 * in which case the screen starts over from the top, as YouTube's app does on reopen. Someone at
 * the top, or nowhere in particular, gets the top.
 */
export function refreshPlacement(
	focus: { row: number; index: number } | undefined,
	changed: number
): Placement {
	const deep = !!focus && (focus.row > 0 || focus.index >= DEEP_INDEX);
	if (!deep) return 'top';
	return changed >= RESET_SHARE ? 'top' : 'keep';
}

type Holder = { __tizenBeaconSend?: (kind: string, message: string) => void };

/** One line for the debug beacon, when the build has one. */
export function reportResume(text: string): void {
	try {
		(globalThis as unknown as Holder).__tizenBeaconSend?.('resume', text);
	} catch {
		// diagnostics only
	}
}

const listeners = new Set<(reason: string) => void>();
let installed = false;
let lastSignal = 0;
let lastTick = 0;

function signal(reason: string): void {
	const now = Date.now();
	if (now - lastSignal < SIGNAL_SPACING_MS) return;
	lastSignal = now;
	reportResume(`signal ${reason}`);
	for (const listener of Array.from(listeners)) listener(reason);
}

function install(): void {
	if (installed || typeof document === 'undefined') return;
	installed = true;
	lastTick = Date.now();
	// The page visibility API is how a Tizen web app learns it was brought back: the app bar and
	// Smart Hub both show the same page again.
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden) signal('visible');
	});
	// A page restored from the back-forward cache is not loaded again.
	window.addEventListener('pageshow', (event) => {
		if ((event as PageTransitionEvent).persisted) signal('pageshow');
	});
	window.addEventListener('focus', () => signal('focus'));
	// A set that wakes from standby may report none of the above; its timers stop while it sleeps,
	// so a tick that arrives long after the last one says it did.
	setInterval(() => {
		const now = Date.now();
		const gap = now - lastTick;
		lastTick = now;
		if (gap > SLEEP_GAP_MS) signal(`wake after ${Math.round(gap / 1000)}s`);
	}, TICK_MS);
}

/** `listener` runs each time the app comes back; returns the way to stop. */
export function watchResume(listener: (reason: string) => void): () => void {
	install();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

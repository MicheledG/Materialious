// The content of the new interface scrolls inside its own container, not the
// window, so SvelteKit does not restore the position on Back. This remembers
// it per address and puts it back once the page has grown tall enough.

const positions = new Map<string, number>();
const MAX_ENTRIES = 50;

let back = false;

/** Told before each navigation: whether it is the browser's Back or Forward. */
export function noteNavigation(type: string): void {
	back = type === 'popstate';
}

/** The page now opening was reached with Back or Forward, so it opens as it was left. */
export function cameBack(): boolean {
	return back;
}

export function scrollKey(url: { pathname: string; search: string }): string {
	return url.pathname + url.search;
}

export function rememberScroll(key: string, top: number): void {
	positions.delete(key);
	positions.set(key, top);
	if (positions.size > MAX_ENTRIES) positions.delete(positions.keys().next().value as string);
}

export function recalledScroll(key: string): number {
	return positions.get(key) ?? 0;
}

/**
 * Scrolls `element` to `top`, retrying while the content is still loading and
 * too short to reach it. Stops at once if the reader scrolls on their own.
 * Returns a function that cancels it.
 */
export function restoreScroll(element: HTMLElement, top: number, timeoutMs = 3000): () => void {
	if (top <= 0) {
		element.scrollTop = 0;
		return () => {};
	}
	let stopped = false;
	let last = -1;
	const started = Date.now();
	const tick = () => {
		if (stopped) return;
		// The reader moved it (not us): leave it alone.
		if (last >= 0 && Math.abs(element.scrollTop - last) > 2) return;
		element.scrollTop = top;
		last = element.scrollTop;
		if (Math.abs(last - top) <= 2 || Date.now() - started > timeoutMs) return;
		setTimeout(tick, 100);
	};
	tick();
	return () => {
		stopped = true;
	};
}

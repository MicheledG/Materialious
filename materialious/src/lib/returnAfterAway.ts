/** Shorter absences are not worth asking the account again. */
export const AWAY_MS = 60_000;
/** The network comes back after the screen does, and what the viewer returned to loads first. */
const SETTLE_MS = 3000;
const TICK_MS = 15_000;

/**
 * Runs `listener` a moment after the page comes back from `AWAY_MS` or more hidden, or asleep: a
 * set or a laptop that wakes may report nothing, but its clock has jumped between two ticks.
 * Returns the way to stop.
 */
export function onReturnAfterAway(
	listener: () => void,
	page: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
	now: () => number = () => Date.now(),
	settleMs = SETTLE_MS,
	tickMs = TICK_MS
): () => void {
	let since: number | undefined = page.hidden ? now() : undefined;
	let lastTick = now();
	let settling: ReturnType<typeof setTimeout> | undefined;
	const back = () => {
		clearTimeout(settling);
		settling = setTimeout(listener, settleMs);
	};
	const changed = () => {
		if (page.hidden) since ??= now();
		else {
			if (since !== undefined && now() - since >= AWAY_MS) back();
			since = undefined;
			lastTick = now();
		}
	};
	const ticks = setInterval(() => {
		const slept = now() - lastTick - tickMs >= AWAY_MS;
		lastTick = now();
		// Hidden, the return itself will tell.
		if (slept && !page.hidden) back();
	}, tickMs);
	page.addEventListener('visibilitychange', changed);
	return () => {
		clearTimeout(settling);
		clearInterval(ticks);
		page.removeEventListener('visibilitychange', changed);
	};
}

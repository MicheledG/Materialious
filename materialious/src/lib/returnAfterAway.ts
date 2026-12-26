/** Shorter absences are not worth asking the account again. */
export const AWAY_MS = 60_000;

/** Runs `listener` when the page comes back after `AWAY_MS` or more hidden; returns the way to stop. */
export function onReturnAfterAway(
	listener: () => void,
	page: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
	now: () => number = Date.now
): () => void {
	let since: number | undefined = page.hidden ? now() : undefined;
	const changed = () => {
		if (page.hidden) since ??= now();
		else {
			if (since !== undefined && now() - since >= AWAY_MS) listener();
			since = undefined;
		}
	};
	page.addEventListener('visibilitychange', changed);
	return () => page.removeEventListener('visibilitychange', changed);
}

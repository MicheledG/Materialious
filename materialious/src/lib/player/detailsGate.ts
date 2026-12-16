// A watch page that starts from the plain streams alone gets its own responses
// (title, description, recommendations) from a YouTube.js session, and making
// that session analyses the player script: seconds of main thread on a cold
// cache, which stall the player's own start (Shaka's manifest work, its first
// request, the media appends). The session therefore waits behind this gate,
// which the player opens once its first frame is out; a cap keeps the details
// from starving if it never is. No imports, so it is unit tested with `node --test`.

const gates = new Map<string, { promise: Promise<void>; open: () => void }>();

/** Resolves when the player has started `videoId`, or after `capMs`. */
export function detailsGate(videoId: string, capMs = 15_000): Promise<void> {
	const existing = gates.get(videoId);
	if (existing) return existing.promise;
	let open!: () => void;
	const promise = new Promise<void>((resolve) => {
		open = () => {
			clearTimeout(timer);
			if (gates.get(videoId)?.promise === promise) gates.delete(videoId);
			resolve();
		};
	});
	const timer = setTimeout(() => open(), capMs);
	gates.set(videoId, { promise, open });
	return promise;
}

/** The player has started `videoId` (or failed to): whoever waits may go. No effect without a gate. */
export function openDetailsGate(videoId: string): void {
	gates.get(videoId)?.open();
}

/** Whether a gate is closed for `videoId` right now. */
export function detailsGateClosed(videoId: string): boolean {
	return gates.has(videoId);
}

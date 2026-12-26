/** Clocks differ a little between devices, and the write made on leaving is stamped just after it. */
const CLOCK_SLACK_MS = 5000;
/** A set waking from standby may have no network yet: the read is tried again for this long. */
const READ_FOR_MS = 4000;
const RETRY_MS = 500;

type Saved = { progress: number; watched: Date; lengthSeconds: number };

/**
 * Where a video that was taken down (the app in the background, a channel opened over it) comes
 * back: where it was left here, unless the account was written afterwards with another position
 * (watched on another device). `held` says the account needs no write until the video moves.
 */
export function returnPosition(
	left: { at: number; time: number },
	saved: Saved | undefined
): { start: number; held: boolean } {
	if (!saved) return { start: left.at, held: true };
	if (Math.floor(saved.progress) === Math.floor(left.at)) return { start: left.at, held: true };
	// Older than the leave: what was written from here never arrived.
	if (saved.watched.getTime() <= left.time + CLOCK_SLACK_MS) return { start: left.at, held: false };
	// A video finished elsewhere starts over, as any other opening of it does.
	const finished = saved.lengthSeconds > 0 && saved.progress >= saved.lengthSeconds - 10;
	return { start: finished ? 0 : saved.progress, held: true };
}

/** The account's entry, asked again while the read fails; undefined when no answer came in time. */
export async function readOnReturn<T>(
	read: () => Promise<T>,
	forMs = READ_FOR_MS,
	retryMs = RETRY_MS
): Promise<T | undefined> {
	let over = false;
	let end: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise<undefined>((resolve) => {
		end = setTimeout(() => {
			over = true;
			resolve(undefined);
		}, forMs);
	});
	const answer = (async () => {
		while (!over) {
			try {
				return await read();
			} catch {
				await new Promise((resolve) => setTimeout(resolve, retryMs));
			}
		}
	})();
	try {
		return await Promise.race([answer, limit]);
	} finally {
		over = true;
		clearTimeout(end);
	}
}

/** Clocks differ a little between devices, and the write made on leaving is stamped just after it. */
const CLOCK_SLACK_MS = 5000;

/**
 * Where a video taken down in the background comes back: where it was left here, unless the account
 * was written afterwards with another position (watched on another device). `held` says the account
 * needs no write until the video moves.
 */
export function returnPosition(
	left: { at: number; time: number },
	saved: { progress: number; watched: Date } | undefined,
	length: number
): { start: number; held: boolean } {
	if (!saved) return { start: left.at, held: true };
	if (Math.floor(saved.progress) === Math.floor(left.at)) return { start: left.at, held: true };
	// Older than the leave: what was written from here never arrived.
	if (saved.watched.getTime() <= left.time + CLOCK_SLACK_MS) return { start: left.at, held: false };
	// A video finished elsewhere starts over, as any other opening of it does.
	const finished = length > 0 && saved.progress >= length - 10;
	return { start: finished ? 0 : saved.progress, held: true };
}

// How often a card was shown on this device without its video being watched: the engine lets a video nobody opens
// sink. Kept on the device, not synced: it is about what this screen has already offered.
export type Seen = Record<string, [count: number, day: number]>;

export const SEEN_MAX = 600;
/** After this many days an old showing no longer counts against a video. */
export const SEEN_DAYS = 14;
const DAY = 86_400_000;

/** One more showing for each id; the oldest entries make room. */
export function addSeen(seen: Seen, videoIds: readonly string[], now: number): Seen {
	const day = Math.floor(now / DAY);
	const out: Seen = {};
	for (const [id, entry] of Object.entries(seen)) if (day - entry[1] <= SEEN_DAYS) out[id] = entry;
	for (const id of videoIds) out[id] = [(out[id]?.[0] ?? 0) + 1, day];
	const ids = Object.keys(out);
	if (ids.length > SEEN_MAX) {
		ids.sort((a, b) => out[a][1] - out[b][1] || out[a][0] - out[b][0]);
		for (const id of ids.slice(0, ids.length - SEEN_MAX)) delete out[id];
	}
	return out;
}

export function seenCounts(seen: Seen, now: number): Record<string, number> {
	const day = Math.floor(now / DAY);
	const out: Record<string, number> = {};
	for (const [id, [count, at]] of Object.entries(seen)) if (day - at <= SEEN_DAYS) out[id] = count;
	return out;
}

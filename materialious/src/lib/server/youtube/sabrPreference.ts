// Videos whose plain streams YouTube cut off part way: SABR for them for six
// hours, whatever the plain clients say. Policy from TubeHaus
// (https://github.com/tubehaus, AGPL-3.0, server/parts/engine_video.py
// `SABR_PREFER_TTL`). Pure, unit tested with `node --test`
// (test/plain-player.test.ts).

export const SABR_PREFER_TTL_MS = 6 * 3600 * 1000;
const MAX_ENTRIES = 2000;

export class SabrPreference {
	private readonly until = new Map<string, number>();

	private readonly now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	mark(videoId: string): boolean {
		const fresh = !this.has(videoId);
		if (this.until.size >= MAX_ENTRIES) {
			const oldest = [...this.until.entries()].sort((a, b) => a[1] - b[1]).slice(0, MAX_ENTRIES / 4);
			for (const [id] of oldest) this.until.delete(id);
		}
		this.until.set(videoId, this.now() + SABR_PREFER_TTL_MS);
		return fresh;
	}

	has(videoId: string): boolean {
		const until = this.until.get(videoId);
		if (until === undefined) return false;
		if (until <= this.now()) {
			this.until.delete(videoId);
			return false;
		}
		return true;
	}
}

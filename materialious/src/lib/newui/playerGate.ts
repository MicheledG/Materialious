// The player stack (Shaka, YouTube.js) is more than 600 KB over the wire. On a slow link it
// competes with the watch page's own chunks, so the title and details came after it. The watch
// page holds the player chunk back until the page chrome has loaded; the cap keeps a stuck
// chunk from ever blocking playback.
const CAP_MS = 4000;

let gate: Promise<unknown> | undefined;

/** Holds the player chunk until `chrome` settles (or the cap passes). */
export function holdPlayerChunk(chrome: Promise<unknown>): void {
	gate = Promise.race([
		chrome.catch(() => undefined),
		new Promise((resolve) => setTimeout(resolve, CAP_MS))
	]);
}

/** Resolves at once unless a watch page is still loading its chrome. */
export function playerChunkGate(): Promise<unknown> {
	return gate ?? Promise.resolve();
}

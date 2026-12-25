// The sleep timer belongs to the session, not to a watch page: it keeps running into the next video
// and the mini player.

import { writable } from 'svelte/store';

export type SleepTimer = { duration: number; endsAt: number };

const WARNING_MS = 10_000;

// Set when a timer runs out and until the viewer is back: nothing starts by itself meanwhile.
export const sleepReached = writable(false);

/** `onEnd` fires at the set time, `onWarning` ten seconds before it (once per timer). */
export function createSleepTimer(hooks: { onEnd: () => void; onWarning: () => void }) {
	const state = writable<SleepTimer | undefined>(undefined);
	let end: ReturnType<typeof setTimeout> | undefined;
	let warning: ReturnType<typeof setTimeout> | undefined;

	function stop() {
		clearTimeout(end);
		clearTimeout(warning);
		state.set(undefined);
	}

	/** Runs for `seconds`; `duration` is what a reset starts over from. */
	function start(seconds: number, duration = seconds) {
		stop();
		sleepReached.set(false);
		state.set({ duration, endsAt: Date.now() + seconds * 1000 });
		warning = setTimeout(hooks.onWarning, Math.max(0, seconds * 1000 - WARNING_MS));
		end = setTimeout(() => {
			stop();
			sleepReached.set(true);
			hooks.onEnd();
		}, seconds * 1000);
	}

	return { subscribe: state.subscribe, start, stop };
}

// Keys of a Samsung TV remote that the TV player reads, and the Tizen API object,
// for a packaged Tizen web app (see docs/FORK.md, "Tizen TV").
//
// A page in a Tizen app does not receive these keys until it asks for them, which
// is what registerTizenKeys() is for, once, as the app starts.

// The keys the control bar needs beside the arrows, Enter and Back.
const KEYS = [
	'MediaPlayPause',
	'MediaPlay',
	'MediaPause',
	'MediaStop',
	'MediaFastForward',
	'MediaRewind'
];

interface TizenInputDevice {
	registerKey: (key: string) => void;
	unregisterKey: (key: string) => void;
}

interface TizenGlobal {
	tvinputdevice?: TizenInputDevice;
}

function tizen(): TizenGlobal | undefined {
	if (typeof window === 'undefined') return;
	return (window as unknown as { tizen?: TizenGlobal }).tizen;
}

/** Whether this page runs inside a Tizen app (a package or a widget). */
export function isTizen(): boolean {
	return tizen()?.tvinputdevice !== undefined;
}

/**
 * Ask the TV for the remote's media keys. A key the app did not register is
 * consumed by the system (MediaPlayPause pauses the whole TV session); a key it
 * did register arrives at the page as a keydown.
 */
export function registerTizenKeys(): void {
	const device = tizen()?.tvinputdevice;
	if (!device) return;

	for (const key of KEYS) {
		try {
			device.registerKey(key);
		} catch {
			// A TV without that key: the page keeps the ones it does get.
		}
	}
}

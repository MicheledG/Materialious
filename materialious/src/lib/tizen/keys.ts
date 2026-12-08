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

/** The Back key of a Samsung remote reaches the page as keyCode 10009 (`XF86Back`). */
export const TIZEN_BACK_KEY_CODE = 10009;

export function isTizenBackKey(event: { keyCode?: number; key?: string }): boolean {
	return event.keyCode === TIZEN_BACK_KEY_CODE || event.key === 'XF86Back';
}

/** Leaves the app: the TV has no window to close, so Back at the first page ends it. */
export function exitTizenApp(): void {
	const application = (
		window as unknown as {
			tizen?: { application?: { getCurrentApplication: () => { exit: () => void } } };
		}
	).tizen?.application;
	try {
		application?.getCurrentApplication().exit();
	} catch {
		// Not inside a Tizen app: nothing to leave.
	}
}

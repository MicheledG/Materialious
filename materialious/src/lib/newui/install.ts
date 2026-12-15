// "Install app": the browser offers installation through `beforeinstallprompt` once, early; the
// event is kept until the profile menu asks for it.
import { get, writable } from 'svelte/store';

interface InstallPromptEvent extends Event {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const offered = writable<InstallPromptEvent | null>(null);

/** Whether the app runs as an installed one already. */
export function isInstalled(): boolean {
	return (
		window.matchMedia('(display-mode: standalone)').matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

if (typeof window !== 'undefined') {
	window.addEventListener('beforeinstallprompt', (event) => {
		event.preventDefault();
		offered.set(event as InstallPromptEvent);
	});
	window.addEventListener('appinstalled', () => offered.set(null));
}

/** True while the browser can install the app and it is not installed. */
export const canInstall = {
	subscribe: (run: (value: boolean) => void) =>
		offered.subscribe((event) => run(event !== null && !isInstalled()))
};

export async function installApp(): Promise<void> {
	const event = get(offered);
	if (!event) return;
	await event.prompt();
	await event.userChoice.catch(() => undefined);
	// The browser allows one prompt per event.
	offered.set(null);
}

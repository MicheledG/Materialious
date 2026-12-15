import { Capacitor } from '@capacitor/core';
import { addToast, toaster } from '#lib/components/Toast.svelte';
import { _ } from '#lib/i18n/index';
import { get } from 'svelte/store';
import { urlsToKeep } from '#lib/offlineUrls';

const TOAST = 'offline';

/** Whether this runtime is a browser that may run the installed app's service worker. */
export function offlineSupported(): boolean {
	return (
		import.meta.env.PWA_OFFLINE &&
		typeof navigator !== 'undefined' &&
		'serviceWorker' in navigator &&
		location.protocol.startsWith('http') &&
		Capacitor.getPlatform() === 'web'
	);
}

/** Registers the worker once the page is idle, then hands it what the first visit loaded. */
export function registerOffline(): void {
	if (!offlineSupported()) return;
	const start = async () => {
		const registration = await navigator.serviceWorker.register('/sw.js', {
			scope: '/',
			updateViaCache: 'none'
		});
		const worker = (await navigator.serviceWorker.ready).active ?? registration.active;
		// The offline toast is a lazy chunk; having it loaded once keeps it for the first time it is needed.
		if (!import.meta.env.TIZEN_BUILD) void import('#lib/newui/toast').catch(() => undefined);
		const names = performance.getEntriesByType('resource').map((entry) => entry.name);
		worker?.postMessage({ type: 'CACHE_URLS', urls: urlsToKeep(names, location.origin) });
	};
	const run = () => void start().catch(() => undefined);
	if (document.readyState === 'complete') setTimeout(run, 1500);
	else window.addEventListener('load', () => setTimeout(run, 1500), { once: true });
}

/** A toast that stays while the device has no connection. */
export function watchConnectivity(): () => void {
	const show = () =>
		addToast({ id: TOAST, closeDelay: 0, data: { text: get(_)('offline'), icon: 'wifi_off' } });
	const hide = () => toaster.removeToast(TOAST);
	if (!navigator.onLine) show();
	window.addEventListener('offline', show);
	window.addEventListener('online', hide);
	return () => {
		window.removeEventListener('offline', show);
		window.removeEventListener('online', hide);
	};
}

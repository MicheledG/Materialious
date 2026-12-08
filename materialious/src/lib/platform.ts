import { getPublicEnv } from '#lib/env';
import { Capacitor } from '@capacitor/core';
import androidTv from '#lib/android/plugins/androidTv';

export type Platform = 'web' | 'ios' | 'electron' | 'android' | 'androidTV';

let cachedPlatform: Platform | null = null;
let updateCheckStarted = false;

export async function resolvePlatform(): Promise<Platform> {
	const native = Capacitor.getPlatform();
	if (native !== 'android') return (cachedPlatform = native as Platform);
	if (getPublicEnv('ANDROID_TV_BUILD') === 'true' && !updateCheckStarted) {
		updateCheckStarted = true;
		void startTvUpdateCheck();
	}
	const { value } = await androidTv.isAndroidTv();
	return (cachedPlatform = value ? 'androidTV' : 'android');
}

async function startTvUpdateCheck(): Promise<void> {
	const [{ checkForUpdate }, { updateChecksDisabled }, { hydrateSettings }, { get }] =
		await Promise.all([
			import('#lib/android/tvUpdater'),
			import('#lib/stores/update'),
			import('#lib/stores/storage'),
			import('svelte/store')
		]);
	// Native settings load asynchronously; read the saved choice, not the default.
	await hydrateSettings();
	if (!get(updateChecksDisabled)) await checkForUpdate(true);
}

export function getPlatform(): Platform {
	if (cachedPlatform) return cachedPlatform;
	const native = Capacitor.getPlatform();
	if (native !== 'android') return (cachedPlatform = native as Platform);
	void resolvePlatform();
	return (cachedPlatform = 'android');
}

/**
 * A Samsung TV's web engine (the packaged Tizen app, `npm run build:tizen`). It
 * is a web page, so the platform stays `web` and no native plugin applies, but
 * it is a TV: remote control, no pointer, read from across a room.
 */
export function isTizenTv(): boolean {
	return typeof navigator !== 'undefined' && /\bTizen\b/.test(navigator.userAgent);
}

/** Whether the interface is the TV one: an Android TV, or a Samsung TV's web app. */
export function isAndroidTv(): boolean {
	return getPlatform() === 'androidTV' || isTizenTv();
}

export function isAndroid(platform: Platform): boolean {
	return platform === 'android' || platform === 'androidTV';
}

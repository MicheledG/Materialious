import { get } from 'svelte/store';
import { Capacitor } from '@capacitor/core';
import { isOwnBackend } from './shared';
import {
	authTokenStore,
	backendInUseStore,
	invidiousAuthStore,
	invidiousInstanceStore,
	materialiousBackendStore,
	rawMasterKeyStore
} from './store';
import { ensureNoTrailingSlash } from './utils';

/** Whether this page has no origin of its own, as the Samsung TV app's does not. */
export function isFileOrigin(): boolean {
	// Chromium reports a file page's `location.origin` as `file://` (the opaque
	// `null` is the origin its requests carry), so the scheme is what is read.
	return typeof window !== 'undefined' && window.location.protocol === 'file:';
}

/**
 * Whether playback and its metadata may go through YouTube.js, whose
 * requests YouTube only accepts from a non-browser client: the app fetches
 * them through this instance's proxy (src/lib/fetchProxy.ts) instead.
 *
 * True where a backend answers that proxy — the page it serves, the TV app it
 * serves from `file://` — on Android and Electron, and wherever a companion
 * fetch answers for the page.
 */
export function isUnrestrictedPlatform(): boolean {
	const backend = isOwnBackend();
	if (backend?.requireCompanion) {
		return (
			Capacitor.getPlatform() === 'android' ||
			Capacitor.getPlatform() === 'electron' ||
			(typeof window !== 'undefined' && !!window.materialiousCompanionFetch)
		);
	}
	return (
		backend !== null ||
		Capacitor.isNativePlatform() ||
		(typeof window !== 'undefined' && !!window.materialiousCompanionFetch)
	);
}

/**
 * The session a page holding no cookie for the backend signs in with: the
 * token it keeps, as `Authorization: Bearer`.
 */
export function getSessionBearer(): string | undefined {
	const token = get(authTokenStore);
	return token ? `Bearer ${token}` : undefined;
}

export function getMaterialiousBackendUrl(): string {
	const remote = get(materialiousBackendStore);
	if (remote) return ensureNoTrailingSlash(remote);
	return '';
}

/** A `file://` page has no origin to send a cookie to. */
export function sessionIsBearer(): boolean {
	return Capacitor.getPlatform() === 'android' || isFileOrigin();
}

export function getMaterialiousAuthHeaders(): HeadersInit {
	const token = get(authTokenStore);
	return token !== undefined ? { Authorization: `Bearer ${token}` } : {};
}

export function isMaterialiousAccountActive(): boolean {
	if (!get(rawMasterKeyStore)) return false;
	return !!isOwnBackend()?.internalAuth;
}

export function remoteMaterialiousSupported(): boolean {
	return Capacitor.getPlatform() === 'electron' || Capacitor.getPlatform() === 'android';
}

/**
 * Whether the whole app runs on YouTube.js, feeds and subscriptions included.
 *
 * A fork build is exactly that: the instance it is served from answers every
 * request through its own backend, so there is no Invidious in its path to
 * switch to — the setting is ignored, whatever a browser has saved.
 */
export function isYTBackend(): boolean {
	if (isForkBuild()) return isUnrestrictedPlatform();
	return get(backendInUseStore) === 'yt' && isUnrestrictedPlatform();
}

/** Whether this is the fork's own build (the instance's backend included). */
function isForkBuild(): boolean {
	return isOwnBackend()?.builtWithBackend === true;
}

/**
 * Whether the account is linked to an Invidious that keeps its subscriptions.
 *
 * Playback stays on YouTube.js, but the feed and the subscription list of that
 * link are the ones the account had before: they are read from, and written to,
 * Invidious, so a person who subscribed there does not start from an empty list.
 */
export function invidiousSubscriptionsLinked(): boolean {
	const auth = get(invidiousAuthStore);
	return !!auth?.token && !!(auth.instance || get(invidiousInstanceStore));
}

/** Whether subscriptions are read from Invidious while playback runs on YouTube.js. */
export function subscriptionsFromInvidious(): boolean {
	return isYTBackend() && invidiousSubscriptionsLinked();
}

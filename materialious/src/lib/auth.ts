import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { get } from 'svelte/store';
import {
	authTokenStore,
	invidiousAuthStore,
	channelCacheStore,
	feedCacheStore,
	invidiousInstanceStore,
	materialiousBackendStore,
	playlistCacheStore,
	personalPlaylistsCacheStore,
	rawMasterKeyStore,
	searchCacheStore,
	playerState,
	videoQueueStore
} from './store';
import { Capacitor } from '@capacitor/core';
import { isOwnBackend } from './shared';
import { Browser } from '@capacitor/browser';
import { clearFeedYTjs } from './api/youtubejs/subscriptions';
import { ensureNoTrailingSlash } from './utils';
import { isMaterialiousAccountActive, isYTBackend } from './backend';
import { deleteKeyValue, getKeyValue, type KeyValue } from './api/backend/keyvalue';
import semver from 'semver';
import { configBackend } from './api/backend';
import { backendFetch } from './api/backend/request';
import { configBackendCache } from './stores/backend';
import {
	addProfile,
	forgetActiveProfile,
	getActiveProfileId,
	hasSavedCredentials,
	loadProfileCredentials,
	persistActiveCredentials,
	setActiveProfile
} from './profiles/store';
import { LEGACY_PROFILE_ID } from './profiles/credentialKeys';
import { setStorageNamespace } from './stores/storage';
import { resetInnertube } from './api/youtubejs';
import { isReachableUnauthorized } from './api/sessionBearer';

export function clearCaches() {
	feedCacheStore.set({});
	searchCacheStore.set({});
	playlistCacheStore.set({});
	personalPlaylistsCacheStore.set(null);
	channelCacheStore.set({});
}

const rememberedMaterialiousUsername = new Map<string, string>();
const pendingUsernameLookups = new Map<string, Promise<void>>();

/**
 * Saves what the app is signed in to as a device profile. A Materialious
 * account is profiled by its server and username; an Invidious account by its
 * instance and username. The username is only read once per server and
 * session, and `addProfile` folds a repeat save into the existing entry, so
 * calling this on every load is harmless — except for making the account the
 * active profile, which `makeActive` reserves for a fresh sign-in.
 */
export function rememberActiveProfile(makeActive = false): void {
	const materialiousBackend = get(materialiousBackendStore);
	const token = get(authTokenStore);

	if (isMaterialiousAccountActive() && materialiousBackend) {
		const key = knownAccountKey(materialiousBackend, token);
		const username = rememberedMaterialiousUsername.get(key);
		if (username) {
			saveMaterialiousProfile(materialiousBackend, username, makeActive);
			return;
		}

		// Not saved yet: the account is named once the server answers.
		if (token && !pendingUsernameLookups.has(key)) {
			void startUsernameLookup(key, materialiousBackend, token, makeActive);
		}
		return;
	}

	const invidious = get(invidiousAuthStore);
	if (invidious) {
		const profile = addProfile('invidious', {
			username: invidious.username,
			instance: invidious.instance ?? get(invidiousInstanceStore) ?? undefined,
			label: invidious.username
		});
		if (makeActive) setActiveProfile(profile.id);
	}
}

/**
 * Records the account just signed in as the active profile. Called from the
 * sign-in paths, where the live credentials are the ones that were just
 * entered, so the account is the one the app is really using — even when it
 * was already saved, in which case `addProfile` folds it back into its entry.
 */
export function registerSignedInProfile(): void {
	rememberActiveProfile(true);
}

/**
 * Materialious accounts are compared by server and username, so a session
 * token is never used as an identity: a new sign-in mints a new token, and the
 * account it belongs to must be found by what the server says.
 */
function knownAccountKey(backendUrl: string, token: string | undefined): string {
	return `${backendUrl}|${token ?? ''}`;
}

function saveMaterialiousProfile(backendUrl: string, username: string, makeActive: boolean): void {
	const profile = addProfile('materialious', { username, backendUrl, label: username });
	if (makeActive) setActiveProfile(profile.id);
}

function startUsernameLookup(
	key: string,
	backendUrl: string,
	token: string,
	makeActive: boolean
): Promise<void> {
	const lookup = fetchMaterialiousUsername(backendUrl, token)
		.then((username) => {
			if (!username) return;
			rememberedMaterialiousUsername.set(key, username);
			saveMaterialiousProfile(backendUrl, username, makeActive);
		})
		.finally(() => pendingUsernameLookups.delete(key));

	pendingUsernameLookups.set(key, lookup);
	return lookup;
}

async function fetchMaterialiousUsername(
	backendUrl: string,
	token: string
): Promise<string | undefined> {
	try {
		const resp = await fetch(`${backendUrl}/api/user/me`, {
			headers: { Authorization: `Bearer ${token}` }
		});
		if (!resp.ok) return undefined;

		const me = await resp.json();
		return typeof me?.username === 'string' && me.username ? me.username : undefined;
	} catch {
		// The username is optional metadata.
		return undefined;
	}
}

export function authProtected() {
	if (!get(invidiousAuthStore) && !isYTBackend()) {
		goto(resolve('/(app)'), { replace: true });
	}
}

async function removeAuthFromBackend() {
	if (!isMaterialiousAccountActive()) return;

	await deleteKeyValue('authToken');
}

export async function syncAuthTokenFromCloud(): Promise<void> {
	if (!get(rawMasterKeyStore)) return;

	// On the web `isOwnBackend()` reads from `configBackendCache`, which is
	// populated asynchronously. Resolve it here so the sync does not depend on
	// a race between QuickConnect and the config fetch in the layout.
	if (!isOwnBackend()) {
		const config = await configBackend();
		if (!config) return;
		configBackendCache.set(config);
	}

	if (!isMaterialiousAccountActive()) return;

	// A session already held on this device wins. Reads can resolve out of
	// order (sign-in and layout), and an unreadable or empty remote value must
	// not wipe a link that still works.
	if (get(invidiousAuthStore)) return;

	let authTokenFromCloud: KeyValue | null;
	try {
		authTokenFromCloud = await getKeyValue('authToken');
	} catch {
		// Remote Materialious instance is unreachable; log out of the account.
		authTokenStore.set(undefined);
		rawMasterKeyStore.set(undefined);
		invidiousAuthStore.set(null);
		return;
	}

	if (typeof authTokenFromCloud !== 'string') {
		invidiousAuthStore.set(null);
		return;
	}

	try {
		invidiousAuthStore.set(JSON.parse(authTokenFromCloud));
	} catch {
		// The stored token cannot be decrypted or parsed on this device; treat
		// the account as having no Invidious link until it is set again.
		invidiousAuthStore.set(null);
	}
}

export async function setInvidiousInstance(
	instanceUrl: string | undefined | null
): Promise<boolean> {
	if (typeof instanceUrl !== 'string') {
		return false;
	}

	let invalidInstance = false;

	const instance = ensureNoTrailingSlash(instanceUrl).toLowerCase();

	try {
		new URL(instance);
	} catch {
		invalidInstance = true;
	}

	if (invalidInstance) return false;

	let resp;
	try {
		resp = await fetch(`${instance}/api/v1/channels/UCH-_hzb2ILSCo9ftVSnrCIQ`);
	} catch {
		invalidInstance = true;
	}

	if (invalidInstance) return false;

	// An instance that answers 401 or 403 exists and merely wants a sign-in:
	// a gate in front of it refuses probes that carry no session.
	if (resp && !resp.ok && !isReachableUnauthorized(resp.status)) {
		return false;
	}

	invidiousInstanceStore.set(instance);
	invidiousAuthStore.set(null);

	await removeAuthFromBackend();

	return true;
}

export async function goToInvidiousLogin() {
	if (!get(invidiousInstanceStore)) return;
	const path = new URL(`${get(invidiousInstanceStore)}/authorize_token`);
	const searchParams = new URLSearchParams({
		scopes: ':feed,:subscriptions*,:playlists*,:history*,:notifications*'
	});
	if (Capacitor.getPlatform() === 'android') {
		searchParams.set('callback_url', 'materialious-auth://');
		path.search = searchParams.toString();
		await Browser.open({ url: path.toString() });
	} else {
		searchParams.set(
			'callback_url',
			`${location.origin}${resolve('/(app)/login/invidious/callback')}`
		);
		path.search = searchParams.toString();
		document.location.href = path.toString();
	}
}

export async function logout() {
	await (isMaterialiousAccountActive() ? materialiousLogout : invidiousLogout)();
}

/**
 * Signs the device in as another saved profile without a fresh login.
 *
 * Everything an account holds in memory is torn down first — caches, the
 * YouTube.js session, the player, the queued videos — while the outgoing
 * account is still the one signed in, then its credentials are saved in its
 * own slot and the incoming profile's are loaded into the live keys. The
 * stores themselves were created at import time and cannot be re-pointed, so
 * the page reloads: the app comes back reading the incoming profile's keys.
 */
export async function switchProfile(id: string): Promise<void> {
	if (id === getActiveProfileId()) {
		goto(resolve('/(app)'));
		return;
	}

	if (id === LEGACY_PROFILE_ID && !hasSavedCredentials(id)) {
		goto(resolve('/(app)/login/internal'));
		return;
	}

	tearDownActiveAccount();
	persistActiveCredentials();
	loadProfileCredentials(id);
	setStorageNamespace(id);

	await goto(resolve('/(app)')).catch(() => {
		// The reload below finishes the switch either way.
	});
	reloadNow();
}

/**
 * Leaves the page right away: every component in it still reads the stores of
 * the account that was just left, so none of it can be shown. The app comes
 * back on the incoming profile's keys.
 */
function reloadNow() {
	location.reload();
	// Some WebViews ignore `reload()`; assigning the current address restarts
	// the page all the same.
	setTimeout(() => location.assign(location.href), 100);
}

/** Releases what the signed-in account keeps in memory, before another takes over. */
function tearDownActiveAccount() {
	playerState.set(undefined);
	videoQueueStore.set([]);
	clearCaches();

	// The YouTube.js session holds YouTube cookies and visitor data of the
	// account that is being left.
	resetInnertube();
	void clearFeedYTjs();
}

export async function invidiousLogout() {
	invidiousAuthStore.set(null);
	clearCaches();
	await removeAuthFromBackend();
	forgetActiveProfile();

	goto(resolve('/(app)'));
}

export async function materialiousLogout() {
	if (isYTBackend()) {
		await clearFeedYTjs();
	}

	if (isOwnBackend()?.internalAuth) {
		backendFetch('/api/user/logout', { method: 'DELETE' }).catch(() => {
			// Remote instance unreachable.
		});
		authTokenStore.set(undefined);
		rawMasterKeyStore.set(undefined);
		// `invidiousAuthStore` is persisted in this browser, so a shared device
		// would otherwise hand the linked Invidious session to the next user.
		invidiousAuthStore.set(null);
		clearCaches();
		forgetActiveProfile();
	}

	goto(resolve('/(app)'));
}

export async function setMaterialiousBackend(
	instanceUrl: string | undefined | null
): Promise<boolean> {
	if (typeof instanceUrl !== 'string') {
		return false;
	}

	let invalid = false;

	const backend = ensureNoTrailingSlash(instanceUrl).toLowerCase();

	try {
		new URL(backend);
	} catch {
		invalid = true;
	}

	if (invalid) return false;

	let resp;
	try {
		resp = await fetch(`${backend}/api/config`);
	} catch {
		invalid = true;
	}

	if (invalid) return false;

	if (resp && !resp.ok) {
		return false;
	}

	try {
		const config = await resp?.json();
		if (config?.backend !== 'materialious' || !config?.internalAuth) {
			return false;
		}
		if (!config?.version || !semver.gte(config.version, '1.17.15')) {
			return false;
		}
	} catch {
		return false;
	}

	materialiousBackendStore.set(backend);
	await removeAuthFromBackend();
	authTokenStore.set(undefined);
	rawMasterKeyStore.set(undefined);
	// The previous server's account is not reachable from this one.
	forgetActiveProfile();

	return true;
}

export async function removeMaterialiousBackend() {
	if (isOwnBackend()?.internalAuth) {
		backendFetch('/api/user/logout', { method: 'DELETE' }).catch(() => {
			// Remote instance unreachable.
		});
	}

	configBackendCache.set(undefined);
	materialiousBackendStore.set(undefined);
	authTokenStore.set(undefined);
	rawMasterKeyStore.set(undefined);
	clearCaches();
}

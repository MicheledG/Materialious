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
	searchCacheStore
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
import { addProfile, forgetActiveProfile } from './profiles/store';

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
 * calling this on every load is harmless.
 */
export function rememberActiveProfile(): void {
	const materialiousBackend = get(materialiousBackendStore);
	const token = get(authTokenStore);

	if (isMaterialiousAccountActive() && materialiousBackend) {
		const key = `${materialiousBackend}|${token ?? ''}`;
		const username = rememberedMaterialiousUsername.get(key);
		if (username) {
			saveMaterialiousProfile(materialiousBackend, username);
			return;
		}

		// Not saved yet: the account is named once the server answers.
		if (token && !pendingUsernameLookups.has(key)) {
			void startUsernameLookup(key, materialiousBackend, token);
		}
		return;
	}

	const invidious = get(invidiousAuthStore);
	if (invidious) {
		addProfile('invidious', {
			username: invidious.username,
			instance: invidious.instance ?? get(invidiousInstanceStore) ?? undefined,
			label: invidious.username
		});
	}
}

function saveMaterialiousProfile(backendUrl: string, username: string): void {
	addProfile('materialious', { username, backendUrl, label: username });
}

function startUsernameLookup(key: string, backendUrl: string, token: string): Promise<void> {
	const lookup = fetchMaterialiousUsername(backendUrl, token)
		.then((username) => {
			if (!username) return;
			rememberedMaterialiousUsername.set(key, username);
			saveMaterialiousProfile(backendUrl, username);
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

	if (resp && !resp.ok) {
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

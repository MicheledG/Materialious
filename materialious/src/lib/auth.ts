import { goto } from '$app/navigation';
import { clearChosen, profileLocked } from './newui/state';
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
import { localDb } from '#lib/dexie';
import { ensureNoTrailingSlash } from './utils';
import { isFileOrigin, isMaterialiousAccountActive, isYTBackend } from './backend';
import { deleteKeyValue, getKeyValue, type KeyValue } from './api/backend/keyvalue';
import { configBackend } from './api/backend';
import { backendFetch } from './api/backend/request';
import { configBackendCache } from './stores/backend';
import {
	clearLiveCredentials,
	discardPendingProfile,
	followOtherTabs,
	getActiveProfileId,
	hasSavedCredentials,
	listProfiles,
	loadProfileCredentials,
	otherSavedProfile,
	persistActiveCredentials,
	restoreActiveCredentials,
	setActiveProfile,
	signOutActiveProfile,
	upsertActiveProfile,
	writeProfileCredential
} from './profiles/store';
import {
	GUEST_PROFILE_ID,
	invidiousKey,
	LEGACY_PROFILE_ID,
	liveCredentialKeys,
	masterKeyKey,
	tokenKey
} from './profiles/credentialKeys';
import { allocateProfileId, makeProfileId, type PendingProfile } from './profiles/pending';
import { isStorageNamespaceStale } from './stores/storage';
import { resetInnertube } from './api/youtubejs';
import { routePathname } from './route';
import { isReachableUnauthorized } from './api/sessionBearer';

export function clearCaches() {
	feedCacheStore.set({});
	searchCacheStore.set({});
	playlistCacheStore.set({});
	personalPlaylistsCacheStore.set(null);
	channelCacheStore.set({});
}

// Set once a switch has started: the page is about to reload onto another profile.
let leavingProfile = false;

const rememberedMaterialiousUsername = new Map<string, string>();
const pendingUsernameLookups = new Map<string, Promise<void>>();

// An "Add account" sign-in in progress: the profile id reserved for the
// account about to sign in, and the profile that stays in use until it does.
// Both survive a reload, because the sign-in page may be reached that way.
const PENDING_PROFILE_KEY = 'pendingProfile';

function readPendingProfile(): PendingProfile | null {
	try {
		const raw = localStorage.getItem(PENDING_PROFILE_KEY);
		if (!raw) return null;

		const parsed = JSON.parse(raw) as Partial<PendingProfile>;
		if (typeof parsed?.id !== 'string' || !parsed.id || parsed.id === LEGACY_PROFILE_ID) {
			return null;
		}

		return {
			id: parsed.id,
			previousId: `${parsed.previousId ?? ''}`,
			returnTo: typeof parsed.returnTo === 'string' ? parsed.returnTo : undefined
		};
	} catch {
		return null;
	}
}

function setPendingProfile(pending: PendingProfile | null): void {
	try {
		if (pending) localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(pending));
		else localStorage.removeItem(PENDING_PROFILE_KEY);
	} catch {
		// Storage is unavailable: the sign-in then simply cannot outlive a reload.
	}
}

// Another tab opening the app drops a sign-in it takes for abandoned (see `+layout.ts`): the
// page still on it takes it back, or finishing it would sign over the account in use.
globalThis.window?.addEventListener('storage', (event) => {
	if (event.key !== PENDING_PROFILE_KEY || event.newValue || !event.oldValue) return;
	if (!isSignInPath(routePathname(new URL(location.href))) || followOtherTabs()) return;

	localStorage.setItem(PENDING_PROFILE_KEY, event.oldValue);
	persistActiveCredentials();
});

export function isSignInPath(pathname: string): boolean {
	return (
		pathname.endsWith('/login/internal') ||
		pathname.endsWith('/login/invidious') ||
		pathname.endsWith('/login/invidious/callback')
	);
}

/** True while an "Add account" sign-in is in progress: the device is still the previous profile's. */
export function isAddingAccount(): boolean {
	return readPendingProfile() !== null;
}

/**
 * Where "Add account" was started from, so cancelling the sign-in returns the
 * user there; `null` when no sign-in is in progress.
 */
export function readAddingAccountOrigin(): string | null {
	return readPendingProfile()?.returnTo || null;
}

/**
 * Saves what the app is signed in to as a device profile. A Materialious
 * account is profiled by its server and username; an Invidious account by its
 * instance and username. The username is only read once per server and
 * session, and `upsertActiveProfile` folds a repeat save into the existing
 * entry, so calling this on every load is harmless. `makeActive` is set by a
 * fresh sign-in, which counts even while an "Add account" is in progress.
 */
export function rememberActiveProfile(makeActive = false): void {
	// The stores still hold the account being left until the reload: whatever
	// they say now must not be filed under the profile being switched to.
	if (leavingProfile || followOtherTabs()) return;
	// The live credentials still belong to the profile the device is signed in
	// to: the account being added is only listed under its reserved id, and
	// takes over once `finishAddingAccount()` loads its own slot.
	if (!makeActive && readPendingProfile()) return;

	// An instance serving its own page has no backend address stored: the page's
	// own origin is the server the account lives on.
	const materialiousBackend =
		get(materialiousBackendStore) ||
		(isOwnBackend() && !isFileOrigin() ? location.origin : undefined);
	const token = get(authTokenStore);

	if (isMaterialiousAccountActive() && materialiousBackend) {
		const key = knownAccountKey(materialiousBackend, token);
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
		upsertActiveProfile('invidious', {
			username: invidious.username,
			instance: invidious.instance ?? get(invidiousInstanceStore) ?? undefined,
			label: invidious.username
		});
	}
}

/**
 * Records the account just signed in as the active profile. Called from the
 * sign-in paths, where the live credentials are the ones that were just
 * entered, so the account is the one the app is really using — even when it
 * was already saved, in which case `upsertActiveProfile` folds it back into its entry.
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

function saveMaterialiousProfile(backendUrl: string, username: string): void {
	upsertActiveProfile('materialious', { username, backendUrl, label: username });
}

function startUsernameLookup(key: string, backendUrl: string, token: string): Promise<void> {
	const lookup = fetchMaterialiousUsername(backendUrl, token)
		.then((username) => {
			if (!username || leavingProfile || followOtherTabs()) return;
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

/**
 * Signs out of the account in use. Every other saved profile keeps its
 * credentials and stays in the list: when one is left the device switches to
 * it instead of asking for a password again.
 */
export async function signOut() {
	if (followOtherTabs()) return;
	tearDownActiveAccount();

	const leftId = getActiveProfileId();
	await (isMaterialiousAccountActive() ? materialiousLogout : invidiousLogout)();

	// Another account still saved on this device takes over, with its own
	// credentials: signing out of one is never signing out of all.
	// A profile with a PIN is not opened by signing out of another one: the picker asks for it.
	// The device waits on guest meanwhile: left on profile #1, whose live keys are now empty,
	// choosing #1 would count as already in use and its saved sign-in would never be loaded.
	const signedOutOn = getActiveProfileId();
	setActiveProfile(GUEST_PROFILE_ID);
	const next = otherSavedProfile(leftId);
	if (!next || profileLocked(next.id)) {
		if (next) {
			clearChosen();
		} else {
			setActiveProfile(signedOutOn);
		}
		await goto(resolve('/(app)/login/internal')).catch(() => {
			// The reload below shows the sign-in page.
		});
		reloadNow();
		return;
	}

	leavingProfile = true;
	loadProfileCredentials(next.id);

	await goto(resolve('/(app)')).catch(() => {
		// The reload below finishes the switch either way.
	});
	reloadNow();
}

/** The logout button's name for signing out of the account in use. */
export const logout = signOut;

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
	if (followOtherTabs()) return;
	if (readPendingProfile()) cancelAddingAccount();

	if (id === getActiveProfileId()) {
		goto(resolve('/(app)'));
		return;
	}

	// Profile #1 signed out: it signs in again into the live keys, so the account
	// in use is saved and leaves them first.
	if (id === LEGACY_PROFILE_ID && !hasSavedCredentials(id)) {
		leavingProfile = true;
		tearDownActiveAccount();
		persistActiveCredentials();
		clearLiveCredentials();
		setActiveProfile(id);
		await openSignInPage();
		return;
	}

	leavingProfile = true;
	tearDownActiveAccount();
	persistActiveCredentials();
	loadProfileCredentials(id);

	await goto(resolve('/(app)')).catch(() => {
		// The reload below finishes the switch either way.
	});
	reloadNow();
}

/**
 * Starts signing in to a new account without signing out of the one in use.
 *
 * A profile id is reserved for it. The account in use is not touched: its
 * credentials stay in the live keys, its settings stay the ones the sign-in page
 * reads, and nothing in the registry changes until the sign-in succeeds. The new
 * profile's own, empty, namespace is read by the page loaded after it.
 */
export function addAccount(): void {
	if (followOtherTabs()) return;
	const existing = readPendingProfile();
	if (existing) discardPendingProfile(existing.id);

	const previousId = getActiveProfileId();
	const id = allocateProfileId(listProfiles(), makeProfileId);
	// A single-page path: the sign-in page cannot send anyone back to an
	// address it did not leave.
	const current = `${location.pathname}${location.search}${location.hash}`;
	const returnTo = current.includes('/login/') ? undefined : current;

	// The sign-in writes to the live keys, so the account in use is saved to its
	// own slot first and loaded back if the sign-in is abandoned.
	persistActiveCredentials();
	setPendingProfile({ id, previousId, returnTo });

	void openSignInPage();
}

/**
 * Opens the sign-in page on fresh stores. A page opened on its address, not a
 * route change followed by a reload, which would land where this was started from.
 */
async function openSignInPage(): Promise<void> {
	if (!isFileOrigin()) {
		location.assign(new URL(resolve('/(app)/login/internal'), location.href).href);
		return;
	}

	goto(resolve('/(app)/login/internal'), { replace: true }).catch(() => {
		// The reload below shows the sign-in page.
	});
	reloadNow();
}

/**
 * Abandons an "Add account" sign-in: the reserved profile and anything a
 * half-finished page wrote under its id go, and the profile in use stays the
 * one it was — its credentials were never moved, and the copy saved for the
 * sign-in goes.
 */
export function cancelAddingAccount(): void {
	const pending = readPendingProfile();
	if (!pending) return;

	setPendingProfile(null);
	discardPendingProfile(pending.id);
	// A sign-in that got as far as the live keys must not leave the account in use without its own.
	if (pending.previousId === getActiveProfileId()) {
		restoreActiveCredentials();
	} else if (hasSavedCredentials(pending.previousId)) {
		loadProfileCredentials(pending.previousId);
	}
}

/**
 * An "Add account" left without cancelling (Back, a closed tab) ends when the app is opened
 * on any other page. True when that changed the live keys, which this page's stores have read.
 */
export function dropAbandonedSignIn(): boolean {
	const live = () => liveCredentialKeys.map((key) => localStorage.getItem(key)).join('\n');
	const before = live();
	cancelAddingAccount();
	return live() !== before;
}

/**
 * Cancels "Add account" and goes back to where it was started from, on a new page: this one's
 * settings were never tied to the account in use.
 */
export async function leaveAddingAccount(): Promise<void> {
	const returnTo = readAddingAccountOrigin();
	cancelAddingAccount();
	await openFreshPage(returnTo ?? resolve('/(app)'));
}

/**
 * A credential entered by an account being added, put where it belongs.
 *
 * While an "Add account" sign-in is in progress the profile in use is still
 * signed in, so the live keys must keep its credentials: the incoming ones go
 * to the reserved id's slot and are loaded when the sign-in completes. Called
 * after the credential stores have been set, so that every reader of those
 * stores has already saved its own copy.
 */
export function placeSignedInCredential(key: string, value: unknown): void {
	const pending = readPendingProfile();
	if (!pending) return;

	writeProfileCredential(pending.id, key, value);
}

/**
 * Goes on with the sign-in an "Add account" started, once the server has
 * accepted the credentials the caller has already put in the stores of the
 * profile being added (see `placeSignedInCredential`).
 *
 * Returns `false`, changing nothing, when no add-account
 * sign-in is in progress: the caller then registers as it always did.
 */
export function finishAddingAccount(): boolean {
	const pending = readPendingProfile();
	if (!pending) return false;

	setPendingProfile(null);

	// The new account's credentials are the live keys now, and the account that
	// was in use was saved to its own slot when the sign-in started. The new
	// profile takes the reserved id; `registerSignedInProfile()` names it.
	setActiveProfile(pending.id);

	return true;
}

/**
 * What every sign-in path does once the server has accepted the credentials:
 * finish an "Add account" that was in progress, then list the account. Resolves
 * once the account has its name, so the profile in use no longer changes.
 */
export async function completeSignIn(): Promise<void> {
	if (isAddingAccount()) {
		// The Invidious link in the live keys is the previous account's, saved in its
		// slot: the added one has only its own, read back from its server.
		invidiousAuthStore.set(null);
		placeSignedInCredential(masterKeyKey, get(rawMasterKeyStore));
		placeSignedInCredential(tokenKey, get(authTokenStore));
		placeSignedInCredential(invidiousKey, get(invidiousAuthStore));
		finishAddingAccount();
	}

	registerSignedInProfile();
	await Promise.all(pendingUsernameLookups.values());
}

/**
 * Goes to `path` once an account has signed in. A sign-in that changed the profile
 * in use needs a new page: this one's stores read and write another profile's keys.
 */
export async function openSignedIn(path: string): Promise<void> {
	if (isStorageNamespaceStale(getActiveProfileId())) return openFreshPage(path);

	await goto(path, { replace: true });
}

async function openFreshPage(path: string): Promise<void> {
	if (!isFileOrigin()) {
		location.replace(new URL(path, location.href).href);
		return;
	}

	await goto(path, { replace: true });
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
	void clearFeed();
}

// YouTube.js's cached subscription feed (clearFeedYTjs), cleared here so this file does not pull
// the library in.
const clearFeed = () => localDb.subscriptionFeed.clear();

export async function invidiousLogout() {
	invidiousAuthStore.set(null);
	clearCaches();
	await removeAuthFromBackend();
	signOutActiveProfile();
}

// Dotted numbers only, which is what a backend reports; a pre-release suffix is ignored.
function versionAtLeast(version: string, minimum: [number, number, number]): boolean {
	const parts = version.split(/[.+-]/).slice(0, 3).map(Number);
	for (let i = 0; i < 3; i++) {
		const part = Number.isFinite(parts[i]) ? parts[i] : 0;
		if (part !== minimum[i]) return part > minimum[i];
	}
	return true;
}

export async function materialiousLogout() {
	if (isYTBackend()) {
		await clearFeed();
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
		signOutActiveProfile();
	}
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
		if (!config?.version || !versionAtLeast(config.version, [1, 17, 15])) {
			return false;
		}
	} catch {
		return false;
	}

	materialiousBackendStore.set(backend);
	await removeAuthFromBackend();
	authTokenStore.set(undefined);
	rawMasterKeyStore.set(undefined);
	// The previous server's account is not reachable from this one; the other
	// saved profiles are other servers' accounts and are left alone.
	signOutActiveProfile();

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

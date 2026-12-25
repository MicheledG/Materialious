import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { secureStorageReady } from '../secureStorage';
import { LEGACY_PROFILE_ID, profileStoragePrefix } from '../profiles/credentialKeys';
import {
	deviceStorageKeys,
	migrateProfileStorage,
	OWNER_KEY,
	personalPrefix,
	personalStorageKeys,
	readActiveProfileId
} from '../profiles/namespaces';
import {
	createLocalStorage,
	persist,
	type StorageInterface,
	type SelfUpdateStorageInterface
} from '@macfja/svelte-persistent-store';
import { serialize, deserialize } from '@macfja/serializer';
import { get, writable } from 'svelte/store';

type StorageListener = (newValue: any) => void;

type HydratableStorage = SelfUpdateStorageInterface<any> & {
	hydrate: (timeoutMs?: number) => Promise<void>;
};

const HYDRATION_TIMEOUT_MS = 2000;
const INITIAL_LOAD_STATE_KEY = 'initialLoadState';

function usesNativeSecureStorage(): boolean {
	return ['android', 'ios'].includes(Capacitor.getPlatform());
}

function createAndroidStorage(): HydratableStorage {
	const listeners = new Map<string, Set<StorageListener>>();
	const hydratedKeys = new Set<string>();
	const hydratedValues = new Map<string, any>();
	const inFlight = new Map<string, Promise<void>>();

	function callListeners(key: string, newValue: any) {
		if (newValue === undefined) return;
		listeners.get(key)?.forEach((listener) => listener(newValue));
	}

	function read(key: string): Promise<void> {
		if (hydratedKeys.has(key)) return Promise.resolve();

		const existing = inFlight.get(key);
		if (existing) return existing;

		const promise = secureStorageReady
			.then(() => SecureStorage.getItem(key))
			.then((value) => {
				if (value === null) return;

				const parsed = deserialize(value);
				if (parsed === undefined) return;

				hydratedValues.set(key, parsed);
				// Mark the key as hydrated before notifying listeners so the
				// store's write-back (triggered by the listener) is persisted.
				hydratedKeys.add(key);
				callListeners(key, parsed);
			})
			.catch((error) => {
				console.error(`Failed to load preference "${key}"`, error);
			})
			.finally(() => {
				hydratedKeys.add(key);
				inFlight.delete(key);
			});

		inFlight.set(key, promise);
		return promise;
	}

	return {
		getValue(key: string): any | null {
			// Start the async read now, but return null so the persisted store
			// keeps its default until the read completes and notifies its listener.
			void read(key);
			return null;
		},
		setValue(key: string, value: any) {
			// Never write before the initial read completes. Otherwise a store's
			// default value can overwrite the user's saved value if the app is
			// killed during startup (see issue #2016).
			if (!hydratedKeys.has(key)) return;

			void secureStorageReady
				.then(() => SecureStorage.setItem(key, serialize(value)))
				.catch((error) => {
					console.error(`Failed to save preference "${key}"`, error);
				});
		},
		deleteValue(key: string) {
			if (!hydratedKeys.has(key)) return;

			void secureStorageReady
				.then(() => SecureStorage.removeItem(key))
				.catch((error) => {
					console.error(`Failed to remove preference "${key}"`, error);
				});
		},
		addListener(key: string, listener: StorageListener) {
			let keyListeners = listeners.get(key);
			if (!keyListeners) {
				keyListeners = new Set();
				listeners.set(key, keyListeners);
			}
			keyListeners.add(listener);

			// The read may have completed before the listener was registered.
			if (hydratedValues.has(key)) {
				const value = hydratedValues.get(key);
				queueMicrotask(() => listener(value));
			}
		},
		removeListener(key: string, listener: StorageListener) {
			listeners.get(key)?.delete(listener);
		},
		async hydrate(timeoutMs = HYDRATION_TIMEOUT_MS) {
			const deadline = Date.now() + timeoutMs;

			while (inFlight.size > 0) {
				const remaining = deadline - Date.now();
				if (remaining <= 0) {
					console.warn('Timed out waiting for native settings to load');
					break;
				}

				await new Promise<void>((resolve) => {
					let settled = false;
					const finish = () => {
						if (settled) return;
						settled = true;
						clearTimeout(timer);
						resolve();
					};

					const timer = setTimeout(finish, remaining);
					Promise.allSettled([...inFlight.values()]).then(finish);
				});
			}
		}
	};
}

let androidStorage: HydratableStorage | undefined;

function baseStorage(): StorageInterface<any> | SelfUpdateStorageInterface<any> {
	if (usesNativeSecureStorage()) {
		androidStorage ??= createAndroidStorage();
		return androidStorage;
	}

	return keepRunning(createLocalStorage(true));
}

/**
 * A store writes its value as it is created, at import: with storage full, a key it does not
 * have yet would otherwise stop the app from starting.
 */
function keepRunning(storage: ReturnType<typeof createLocalStorage>) {
	return {
		...storage,
		setValue(key: string, value: any) {
			try {
				storage.setValue(key, value);
			} catch (error) {
				console.error(`Failed to save preference "${key}"`, error);
			}
		}
	};
}

// Everything persisted through `createStorage()`, bar the device's own keys, belongs to the
// profile that was active when the page loaded. Stores are created at import time and cannot be
// re-pointed, so the namespace never changes: whoever changes the active profile loads a new
// page. Profile #1 has the empty prefix, the key layout every single-account install has, except
// for what was learned about its owner (see `personalPrefix`).
//
// Native secure storage (the old Capacitor app) stays unprefixed: it reads asynchronously, the
// profile list is never read back there, so no second profile survives a restart.

function prefixed(key: string): string {
	if (deviceStorageKeys.has(key)) return key;
	if (personalStorageKeys.includes(key) && !usesNativeSecureStorage()) {
		return `${pagePrefix || personalPrefix(LEGACY_PROFILE_ID)}${key}`;
	}
	return `${pagePrefix}${key}`;
}

/** True when the stores of this page are another profile's than `profileId`. */
export function isStorageNamespaceStale(profileId: string): boolean {
	return !usesNativeSecureStorage() && profileStoragePrefix(profileId) !== pagePrefix;
}

function createNamespacedStorage(
	backing: StorageInterface<any> | SelfUpdateStorageInterface<any>
): SelfUpdateStorageInterface<any> {
	const listenerKey = (key: string) => prefixed(key);

	return {
		getValue(key: string) {
			return backing.getValue(prefixed(key));
		},
		setValue(key: string, value: any) {
			backing.setValue(prefixed(key), value);
		},
		deleteValue(key: string) {
			backing.deleteValue(prefixed(key));
		},
		addListener(key: string, listener: StorageListener) {
			if ('addListener' in backing) backing.addListener(listenerKey(key), listener);
		},
		removeListener(key: string, listener: StorageListener) {
			if ('removeListener' in backing) backing.removeListener(listenerKey(key), listener);
		}
	};
}

let activeStorage: SelfUpdateStorageInterface<any> | undefined;

export function createStorage(): StorageInterface<any> | SelfUpdateStorageInterface<any> {
	activeStorage ??= createNamespacedStorage(baseStorage());
	return activeStorage;
}

/**
 * Storage for what belongs to the device rather than to an account — which
 * server to talk to, which profile is active, language of the interface — so
 * it is readable before anyone is signed in and shared by every profile.
 */
export function createGlobalStorage(): SelfUpdateStorageInterface<any> {
	return baseStorage() as SelfUpdateStorageInterface<any>;
}

/** Removes every key a deleted profile wrote through `createStorage()`. */
export function eraseProfileStorage(profileId: string): void {
	if (profileId === LEGACY_PROFILE_ID) return;

	const backing = baseStorage();
	for (const key of profilesNamespaceKeys) {
		backing.deleteValue(`${profileStoragePrefix(profileId)}${key}`);
	}
}

const personalResets = new Set<() => void>();

/** A store holding something learned about one person empties itself when that is erased. */
export function onPersonalDataErased(reset: () => void): void {
	personalResets.add(reset);
}

/** Removes what was learned in a profile's namespace, from storage and from this page. */
export function erasePersonalData(profileId: string): void {
	const keys = [...personalStorageKeys, OWNER_KEY];

	if (usesNativeSecureStorage()) {
		// One namespace for everybody. Removed directly: the storage above ignores a key
		// no store has read yet.
		for (const key of keys) {
			void secureStorageReady
				.then(() => SecureStorage.removeItem(key))
				.catch((error) => console.error(`Failed to remove preference "${key}"`, error));
		}
	} else {
		const backing = baseStorage();
		for (const key of keys) backing.deleteValue(`${personalPrefix(profileId)}${key}`);
		// Left by a tab of a build from before, or by a move that did not finish.
		if (profileId === LEGACY_PROFILE_ID) {
			for (const key of personalStorageKeys) backing.deleteValue(key);
		}
		if (profileStoragePrefix(profileId) !== pagePrefix) return;
	}

	personalResets.forEach((reset) => reset());
}

// Native storage answers asynchronously: a store reads the owner ahead of the sign-in.
const nativeOwner = usesNativeSecureStorage()
	? persist(writable(''), baseStorage() as SelfUpdateStorageInterface<string>, OWNER_KEY)
	: undefined;

/**
 * Notes which account a profile's namespace is about. Another one than before (or than the
 * `listed` one, when nothing was noted yet) finds nothing learned about its predecessor.
 */
export function claimPersonalData(profileId: string, account: string, listed?: string): void {
	const key = `${personalPrefix(profileId)}${OWNER_KEY}`;
	const previous = (nativeOwner ? get(nativeOwner) : baseStorage().getValue(key)) || listed;

	if (previous && previous !== account) erasePersonalData(profileId);

	if (nativeOwner) nativeOwner.set(account);
	else baseStorage().setValue(key, account);
}

/**
 * Every key the namespace applies to. Kept next to the stores so deleting a
 * profile leaves nothing of it behind; the profiles tests check that it covers
 * everything `src/lib/stores` persists.
 */
export const profilesNamespaceKeys: readonly string[] = [
	'materialiousAuthToken',
	'rawMasterKey',
	'authToken',
	'invidiousInstance',
	'backendInUse',
	'notificationsClearedAt',
	'interfaceRegion',
	'amoledTheme',
	'showWarning',
	'searchSuggestions',
	'forceCase',
	'autoExpandComments',
	'autoExpandDesc',
	'hideShorts',
	'subscriptionsOrder',
	'autoExpandChapters',
	'watchOnYouTubeButton',
	'disableThumbnailAvatars',
	'defaultPage',
	'searchHistoryEnabled',
	'searchHistory',
	'advancedTheming',
	'borderRadius',
	'customThemes',
	'preserveTranslation',
	'showMobileBackButton',
	'themeColor',
	'darkMode',
	'autoPlay',
	'audioOnlyByDefault',
	'alwaysLoop',
	'proxyVideos',
	'savePlaybackPosition',
	'fitScreenByDefault',
	'theatreModeByDefault',
	'defaultQuality',
	'autoplayNextByDefault',
	'youTubeJsFallback',
	'youTubeEmbedFallback',
	'youTubeJsAlways',
	'preferMuxed',
	'androidAutoFullscreen',
	'androidRotateOnTilt',
	'androidLockOrientation',
	'defaultLanguage',
	'CCByDefault',
	'defaultSubtitleLanguage',
	'defaultPlaybackSpeed',
	'miniplayerEnabled',
	'pauseOnNetworkChange',
	'androidAutoPip',
	'preferredVolume',
	'sleepTimerShakeToReset',
	'sleepTimerVibrateBeforeEnd',
	'subtitleSettings',
	'captionRules',
	'watchHistoryEnabled',
	'engineCullYT',
	'engineCooldownYT',
	'engineMaxConcurrentChannels',
	'engineFallbacks',
	'keybinds',
	'returnYtDislikes',
	'returnYTDislikesInstance',
	'sponsorBlock',
	'sponsorBlockUrl',
	'sponsorBlockCategoriesv2',
	'sponsorBlockDisplayToast',
	'sponsorBlockTimeline',
	'deArrowInstance',
	'deArrowEnabled',
	'deArrowTitlesOnly',
	'deArrowThumbnailInstance',
	'filterContentList',
	'filterContentUrl',
	'filterContentUrlAutoUpdate',
	'feedProfile',
	'feedDevice',
	'feedSeen',
	'channelLatest',
	'uploadsSeen',
	'personalOwner',
	// The instance's defaults have been applied to this profile.
	'initialLoadState'
];

function loadNamespace(): string {
	if (typeof window === 'undefined' || usesNativeSecureStorage()) return '';

	try {
		migrateProfileStorage(window.localStorage, profilesNamespaceKeys);
	} catch (error) {
		// Storage full or unavailable: the next load tries again.
		console.error('Failed to move the settings to their profile', error);
	}

	try {
		return profileStoragePrefix(readActiveProfileId(window.localStorage));
	} catch {
		return '';
	}
}

// Here, after the key list and before any importer can create a store.
const pagePrefix = loadNamespace();

/**
 * Wait for every persisted store's initial read to finish.
 *
 * Native secure storage is asynchronous, so routing decisions (setup,
 * login, default page) must not run against store defaults.
 */
export async function hydrateSettings(timeoutMs?: number): Promise<void> {
	if (!usesNativeSecureStorage() || !androidStorage) return;

	await androidStorage.hydrate(timeoutMs);
}

/**
 * Returns true the first time it is called for this page's profile and records that
 * the instance defaults have been applied.
 *
 * Uses secure storage on native platforms so a cleared WebView localStorage cannot
 * re-apply DEFAULT_SETTINGS and wipe the user's settings.
 */
export async function consumeInitialLoadState(): Promise<boolean> {
	if (usesNativeSecureStorage()) {
		try {
			await secureStorageReady;
			const value = await SecureStorage.getItem(INITIAL_LOAD_STATE_KEY);
			if (value !== null) return false;

			// Migrate the legacy localStorage flag so upgrading users don't
			// re-apply instance defaults over their existing settings.
			let legacyFlag: string | null = null;
			try {
				legacyFlag = localStorage.getItem(INITIAL_LOAD_STATE_KEY);
			} catch {
				// Ignore unavailable localStorage.
			}

			// The WebView's localStorage may already have been cleared by the
			// time this migration runs. Existing preferences are still proof
			// that this is not a fresh install, so treat them as such.
			let hasExistingSettings = false;
			try {
				const keys = await SecureStorage.keys();
				hasExistingSettings = keys.some((key) => key !== INITIAL_LOAD_STATE_KEY);
			} catch {
				// Ignore if the plugin cannot enumerate keys.
			}

			await SecureStorage.setItem(INITIAL_LOAD_STATE_KEY, '0');
			return legacyFlag === null && !hasExistingSettings;
		} catch {
			return true;
		}
	}

	try {
		const key = prefixed(INITIAL_LOAD_STATE_KEY);
		if (localStorage.getItem(key) === null) {
			localStorage.setItem(key, '0');
			return true;
		}
	} catch {
		return true;
	}

	return false;
}

export function ifNotWebDefault(givenValue: any, defaultValue: any): any {
	if (typeof givenValue !== 'undefined' && givenValue !== null) {
		return givenValue;
	} else if (defaultValue && Capacitor.getPlatform() !== 'web') {
		return defaultValue;
	}
}

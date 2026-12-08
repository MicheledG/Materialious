import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';
import { masterKeyKey, tokenKey } from '../profiles/credentialKeys';
import type { IsOwnBackend } from '#lib/shared/index';
import { getPublicEnv } from '../env';
import { ensureNoTrailingSlash } from '../utils';

export const rawMasterKeyStore: Writable<string | undefined> = persist(
	writable(),
	createStorage(),
	masterKeyKey
);

// A build can ship with its backend (the Tizen build does, tizen/tizen.env): the
// app then opens on that instance's sign-in rather than on a setup page.
export const materialiousBackendStore: Writable<string | undefined> = persist(
	writable(
		getPublicEnv('DEFAULT_MATERIALIOUS_BACKEND')
			? ensureNoTrailingSlash(getPublicEnv('DEFAULT_MATERIALIOUS_BACKEND') as string)
			: undefined
	),
	createStorage(),
	'materialiousBackendUrl'
);

export const authTokenStore: Writable<string | undefined> = persist(
	writable(),
	createStorage(),
	tokenKey
);

export const disableSettingsSyncStore: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'disableSettingsSync'
);

export const configBackendCache: Writable<IsOwnBackend | undefined> = writable();

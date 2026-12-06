import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';
import { masterKeyKey, tokenKey } from '../profiles/credentialKeys';
import type { IsOwnBackend } from '#lib/shared/index';

export const rawMasterKeyStore: Writable<string | undefined> = persist(
	writable(),
	createStorage(),
	masterKeyKey
);

export const materialiousBackendStore: Writable<string | undefined> = persist(
	writable(),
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

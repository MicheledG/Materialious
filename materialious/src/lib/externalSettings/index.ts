import { page } from '$app/state';
import { get } from 'svelte/store';
import { z } from 'zod';

import { bindStoreToBackend } from './bindStore';
import { persistedStores, ensureBackendPersistedStores, type PersistedStore } from './settings';

import { getPublicEnv } from '#lib/env';
import { isMaterialiousAccountActive } from '#lib/backend';
import { addOrUpdateKeyValue, getKeyValue } from '#lib/api/backend/keyvalue';
import {
	consumeInitialLoadState,
	disableSettingsSyncStore,
	hydrateSettings,
	rawMasterKeyStore
} from '#lib/store';

const dontAutoSync = ['authToken'];

const rereads: (() => Promise<void>)[] = [];
let refreshing: Promise<unknown> | undefined;
/** A request that standby left hanging must not hold the next refresh back. */
const REFRESH_LIMIT_MS = 20_000;

/**
 * Takes in what other devices changed since the settings were read. The reads start together, so
 * they share one request for all keys.
 */
export function refreshSyncedSettings(): void {
	if (refreshing) return;
	const mine = Promise.all(rereads.map((reread) => reread()));
	const done = () => {
		if (refreshing === mine) refreshing = undefined;
	};
	refreshing = mine;
	mine.then(done, done);
	setTimeout(done, REFRESH_LIMIT_MS);
}

export async function syncSettingsToBackend() {
	// Never push store defaults to the account before Android has finished
	// loading the locally persisted values.
	await hydrateSettings();

	if (!isMaterialiousAccountActive() || !get(rawMasterKeyStore) || get(disableSettingsSyncStore))
		return;

	ensureBackendPersistedStores();

	// Some stores are only created above, so make sure their initial local
	// read has completed before remote values are applied.
	await hydrateSettings();

	await Promise.all(
		persistedStores.map(async (store) => {
			if (store.excludeFromBackendSync || dontAutoSync.includes(store.name)) return;

			const reread = await bindStoreToBackend(store.store, {
				read: () => getKeyValue(store.name),
				parse: (raw) => parseWithSchema(store.schema, raw),
				write: async (text) => {
					// A refused write leaves the account older than this device.
					const response = await addOrUpdateKeyValue(store.name, text);
					if (!response.ok) throw new Error(`keyValue write answered ${response.status}`);
				},
				serialize: (value) =>
					store.serialize ? store.serialize(value) : (value?.toString() as string),
				enabled: () => !!get(rawMasterKeyStore) && !get(disableSettingsSyncStore)
			});
			rereads.push(reread);
		})
	);
}

export async function exportSettingsToAccount() {
	await hydrateSettings();
	if (!isMaterialiousAccountActive() || !get(rawMasterKeyStore)) {
		throw new Error('A Materialious account must be signed in.');
	}

	ensureBackendPersistedStores();
	await hydrateSettings();
	await Promise.all(
		persistedStores.map(async (store) => {
			if (store.excludeFromBackendSync || dontAutoSync.includes(store.name)) return;
			const value = get(store.store);
			if (value === undefined) return;
			await addOrUpdateKeyValue(
				store.name,
				store.serialize ? store.serialize(value) : value?.toString()
			);
		})
	);
}

export async function importSettingsFromAccount() {
	await hydrateSettings();
	if (!isMaterialiousAccountActive() || !get(rawMasterKeyStore)) {
		throw new Error('A Materialious account must be signed in.');
	}

	ensureBackendPersistedStores();
	await hydrateSettings();
	await Promise.all(
		persistedStores.map(async (store) => {
			if (store.excludeFromBackendSync || dontAutoSync.includes(store.name)) return;
			const value = await getKeyValue(store.name);
			if (value === null) return;
			const parsed = parseWithSchema(store.schema, value);
			if (parsed !== undefined) store.store.set(parsed);
		})
	);
}

export function parseWithSchema<T>(schema: z.ZodType<T>, raw: unknown): T | undefined {
	try {
		if (typeof raw === 'string') {
			// Try JSON first (records / objects)
			try {
				return schema.parse(JSON.parse(raw));
			} catch {
				return schema.parse(raw);
			}
		}
		return schema.parse(raw);
	} catch {
		return undefined;
	}
}

function setStores(
	toSet: Record<string, unknown>,
	overwriteExisting = false,
	allowedNames?: Set<string>
) {
	if (!overwriteExisting) return;

	const stores = allowedNames
		? persistedStores.filter((s) => allowedNames.has(s.name))
		: persistedStores;

	for (const { name, store, schema } of stores) {
		const raw = toSet[name];
		if (raw === undefined) continue;

		const parsed = parseWithSchema(schema, raw);
		if (parsed !== undefined) {
			store.set(parsed);
		}
	}
}

export async function loadSettingsFromFile(file: File, storeNames?: string[]) {
	const fileContents = await file.text();

	let fileJson: Record<any, any> | undefined;
	try {
		fileJson = JSON.parse(fileContents);
	} catch {
		// Handled outside of catch.
	}

	if (!fileJson) return;

	const allowedNames = storeNames ? new Set(storeNames) : undefined;
	setStores(fileJson, true, allowedNames);
}

export async function loadSettingsFromEnv() {
	const defaultSettings = getPublicEnv('DEFAULT_SETTINGS');

	if (typeof defaultSettings !== 'string') return;

	let raw = defaultSettings;

	// Docker wraps env vars in quotes
	if (raw.startsWith('"')) raw = raw.slice(1);
	if (raw.endsWith('"')) raw = raw.slice(0, -1);

	const isInitialLoad = await consumeInitialLoadState();

	try {
		const parsed = JSON.parse(raw);
		setStores(parsed, isInitialLoad);
	} catch (err) {
		console.error(err);
	}
}

export function bookmarkletSaveToUrl(stores: PersistedStore<any>[] = persistedStores): string {
	const url = new URL(location.origin);

	for (const { name, store, serialize, excludeFromBookmarklet } of stores) {
		const value = get(store);
		const encoded = serialize ? serialize(value) : value?.toString();

		if (encoded !== undefined && !excludeFromBookmarklet) {
			url.searchParams.set(name, encoded);
		}
	}

	return url.toString();
}

export function settingsToJson(stores: PersistedStore<any>[] = persistedStores): string {
	const settings: Record<string, string> = {};

	for (const { name, store, excludeFromBookmarklet } of stores) {
		const value = get(store);
		if (!excludeFromBookmarklet) {
			settings[name] = value;
		}
	}

	return JSON.stringify(settings);
}

export function bookmarkletLoadFromUrl() {
	const toSet: Record<string, string> = {};

	page.url.searchParams.forEach((value, key) => {
		toSet[key] = value;
	});

	setStores(toSet, true);
}

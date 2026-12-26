import { decryptWithMasterKey, encryptWithMasterKey } from './encryption';
import { backendFetch } from './request';

export async function addOrUpdateKeyValue(key: string, value: string) {
	const valueEncrypted = await encryptWithMasterKey(value);

	return backendFetch(`/api/user/keyValue/${key}`, {
		method: 'POST',
		body: JSON.stringify({
			valueCipher: valueEncrypted?.cipher,
			valueNonce: valueEncrypted?.nonce
		})
	});
}

/**
 * Stores and deletes several rows in one transaction, for a value cut into rows: written one by one, the
 * rows of two devices can mix, and neither value is left whole.
 */
export async function replaceKeyValues(rows: [string, string][], remove: string[]) {
	const sealed = [];
	for (const [key, value] of rows) {
		const encrypted = await encryptWithMasterKey(value);
		if (!encrypted) throw new Error('no master key');
		sealed.push({ key, valueCipher: encrypted.cipher, valueNonce: encrypted.nonce });
	}
	const resp = await backendFetch('/api/user/keyValue', {
		method: 'POST',
		body: JSON.stringify({ rows: sealed, remove })
	});
	if (!resp.ok) throw new Error(`keyValue write answered ${resp.status}`);
}

export async function deleteKeyValue(key: string) {
	await backendFetch(`/api/user/keyValue/${key}`, {
		method: 'DELETE'
	});
}

export type KeyValue = boolean | number | string[] | string | object | undefined;

type KeyValueRow = { key: string; valueCipher: string; valueNonce: string };

// Reads started together (every setting at startup) share one request for all
// keys. The map is dropped once it arrives, so a later read is never stale.
let allRowsInFlight: Promise<Map<string, KeyValueRow> | null> | undefined;

async function fetchAllRows(): Promise<Map<string, KeyValueRow> | null> {
	const resp = await backendFetch('/api/user/keyValue', { method: 'GET' });
	// An older backend has no such route: the caller asks key by key.
	if (resp.status === 404 || resp.status === 405) return null;
	// Any other refusal reads as before: nothing stored.
	if (!resp.ok) return new Map();

	const rows = (await resp.json()) as KeyValueRow[];
	return new Map(rows.map((row) => [row.key, row]));
}

function loadAllRows() {
	if (!allRowsInFlight) {
		const request = fetchAllRows();
		allRowsInFlight = request;
		const clear = () => {
			if (allRowsInFlight === request) allRowsInFlight = undefined;
		};
		request.then(clear, clear);
	}
	return allRowsInFlight;
}

async function decryptRow(row: KeyValueRow | undefined): Promise<KeyValue | null> {
	if (!row) return null;
	return (await decryptWithMasterKey(row.valueNonce, row.valueCipher)) ?? null;
}

export async function getKeyValue(key: string): Promise<KeyValue | null> {
	const rows = await loadAllRows();
	if (rows) return decryptRow(rows.get(key));

	const resp = await backendFetch(`/api/user/keyValue/${key}`, {
		method: 'GET'
	});

	if (!resp.ok) return null;

	return decryptRow(await resp.json());
}

/**
 * Several keys in one read: a profile of two dozen chunks is one request, not two dozen. A key
 * with no row is absent from the map.
 */
export async function getKeyValues(keys: string[]): Promise<Map<string, KeyValue>> {
	const out = new Map<string, KeyValue>();
	const rows = await loadAllRows();
	if (rows) {
		for (const key of keys) {
			const value = await decryptRow(rows.get(key));
			if (value !== null) out.set(key, value);
		}
		return out;
	}
	for (const key of keys) {
		const value = await getKeyValue(key);
		if (value !== null) out.set(key, value);
	}
	return out;
}

/**
 * Several keys in one read, for a caller that must tell "nothing stored" from "could not read":
 * a refused request, an older backend, or a row that does not decrypt all throw, and a key with
 * no row is absent from the map.
 */
export async function getKeyValuesStrict(keys: string[]): Promise<Map<string, KeyValue>> {
	const resp = await backendFetch('/api/user/keyValue', { method: 'GET' });
	if (!resp.ok) throw new Error(`keyValue list answered ${resp.status}`);
	const rows = (await resp.json()) as KeyValueRow[];
	const byKey = new Map(rows.map((row) => [row.key, row]));
	const out = new Map<string, KeyValue>();
	for (const key of keys) {
		const row = byKey.get(key);
		if (!row) continue;
		const value = await decryptWithMasterKey(row.valueNonce, row.valueCipher);
		if (value === null || value === undefined) throw new Error(`keyValue ${key} did not decrypt`);
		out.set(key, value);
	}
	return out;
}

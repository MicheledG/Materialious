import { Capacitor } from '@capacitor/core';
import { Nodejs } from '@capawesome/capacitor-nodejs';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { secureStorageReady } from './secureStorage';
import { loadSodium } from '#lib/api/backend/sodium';
import { timeout } from '#lib/utils';
import { get } from 'svelte/store';
import {
	interfaceAllowInsecureRequests,
	authTokenStore,
	materialiousBackendStore
} from '#lib/stores';
import { proxiedMediaUrl } from './nativeProxyAuth.pure';

export { proxiedMediaUrl };

const TOKEN_KEY = 'androidProxySessionToken';
const TOKEN_HEADER = 'X-Materialious-Session';

// The native side's ask, mirrored from static/nodejsAndroid/sessionHandshake.js.
// The page answers it with `refresh-proxy-session` and the persisted token.
const SESSION_REQUIRED_EVENT = 'proxy-session-required';
const SESSION_REFRESH_EVENT = 'refresh-proxy-session';

let provisionedToken: Promise<string> | undefined;

async function waitForNode(): Promise<void> {
	let ready = false;
	while (!ready) {
		({ ready } = await Nodejs.isReady());
		if (!ready) await timeout(100);
	}
}

/** The persisted proxy token, generated on first use and kept across launches. */
async function persistedToken(): Promise<string> {
	const sodium = await loadSodium();
	await secureStorageReady;
	let token = await SecureStorage.getItem(TOKEN_KEY);

	if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
		token = sodium.to_base64(sodium.randombytes_buf(32), sodium.base64_variants.URLSAFE_NO_PADDING);
		await SecureStorage.setItem(TOKEN_KEY, token);
	}

	return token;
}

/**
 * The token belongs to the page, not to a runtime process: the native side can
 * start again under a live page (the process trimmed in the background) and
 * comes back without it. The runtime asks with `proxy-session-required`, and
 * the page answers with the token it already holds.
 */
async function answerSessionRequired(message: unknown): Promise<void> {
	const event = message as { eventName?: string };
	if (event?.eventName !== SESSION_REQUIRED_EVENT) return;
	const token = await persistedToken();
	await waitForNode();
	await Nodejs.send({ eventName: SESSION_REFRESH_EVENT, args: [token] });
}

let sessionAsksListener: Promise<{ remove: () => Promise<void> }> | undefined;

function listenForSessionAsks(): Promise<{ remove: () => Promise<void> }> {
	sessionAsksListener ??= Nodejs.addListener('message', (event) => {
		void answerSessionRequired(event).catch(() => {
			// The runtime asks again, at its own pace, on the next request.
		});
	});
	return sessionAsksListener;
}

async function provisionToken(): Promise<string> {
	const token = await persistedToken();

	await waitForNode();

	const sodium = await loadSodium();
	const requestId = sodium.to_hex(sodium.randombytes_buf(16));
	const acknowledged = new Promise<void>((resolve) => {
		const listener = Nodejs.addListener('message', (event) => {
			if (event.eventName !== 'proxy-session-ready' || event.args[0] !== requestId) return;
			void listener.then((handle) => handle.remove());
			resolve();
		});
	});

	// The persisted TLS setting rides on the acknowledged handshake, so every proxied
	// request (which awaits this token) is guaranteed to see it — including after a cold start.
	await Nodejs.send({
		eventName: 'set-proxy-session',
		args: [token, requestId, get(interfaceAllowInsecureRequests)]
	});
	await acknowledged;
	await listenForSessionAsks();
	return token;
}

export function getNativeProxyToken(): Promise<string> {
	if (Capacitor.getPlatform() !== 'android') return Promise.resolve('');
	provisionedToken ??= provisionToken().catch((error) => {
		provisionedToken = undefined;
		throw error;
	});
	return provisionedToken;
}

// Keeps the native TLS verification in sync with the setting for the whole app lifetime,
// independent of whether any settings UI is mounted (it never is on Android TV).
function syncInsecureTlsSetting() {
	const platform = Capacitor.getPlatform();
	let isInitialValue = true;

	interfaceAllowInsecureRequests.subscribe(async (isAllowed) => {
		const initial = isInitialValue;
		isInitialValue = false;
		try {
			if (platform === 'android') {
				// The initial value is delivered by the session handshake in provisionToken.
				if (initial) return;
				await waitForNode();
				await Nodejs.send({ eventName: 'set-insecure-tls', args: [isAllowed] });
			} else if (platform === 'electron') {
				await window.electronAPI.setAllowInsecureSSL(isAllowed);
			}
		} catch {
			// Android re-applies the persisted setting on the next session handshake.
		}
	});
}

syncInsecureTlsSetting();

// The Materialious backend and session the native transport may attach to
// requests on the backend's own origin: the page cannot set a header on a
// request the player's filter does not see, nor on a native element's own
// fetch. Only the pair is sent, and the transport holds it in memory.
function syncMaterialiousSession() {
	if (Capacitor.getPlatform() !== 'android') return;

	let sentBackend: string | undefined;
	let sentToken: string | undefined;

	const send = () => {
		const backend = get(materialiousBackendStore) ?? '';
		const token = get(authTokenStore) ?? '';
		if (backend === sentBackend && token === sentToken) return;
		sentBackend = backend;
		sentToken = token;
		void waitForNode()
			.then(() => Nodejs.send({ eventName: 'set-materialious-session', args: [backend, token] }))
			.catch(() => {
				// Retried on the next change; the transport then has no session.
				sentBackend = undefined;
				sentToken = undefined;
			});
	};

	materialiousBackendStore.subscribe(send);
	authTokenStore.subscribe(send);
}

syncMaterialiousSession();

export { TOKEN_HEADER };

import { Capacitor } from '@capacitor/core';
import { getUserLocale } from '#lib/i18n/index';
import { getMaterialiousBackendUrl, sessionIsBearer } from '#lib/backend';
import { normalizeContentRegion } from '#lib/regions';
import {
	authTokenStore,
	interfacePreserveTranslation,
	interfaceRegionStore,
	invidiousAuthStore,
	invidiousInstanceStore
} from '#lib/store';
import { get } from 'svelte/store';
import { sessionBearerForUrl, withSessionBearer, type SessionBearerInput } from '../sessionBearer';

export function buildPath(path: string): URL {
	return setLocale(new URL(`${get(invidiousInstanceStore)}/api/v1/${path}`));
}

/**
 * The instance of the account's Invidious link, for the calls that go to the link
 * itself: a device that never typed an instance still has the one the link names.
 */
export function buildLinkedPath(path: string): URL {
	const linked = get(invidiousAuthStore)?.instance;
	const instance = linked || get(invidiousInstanceStore) || '';
	return setLocale(new URL(`${instance.replace(/\/$/, '')}/api/v1/${path}`));
}

export function setLocale(url: URL): URL {
	const region = normalizeContentRegion(get(interfaceRegionStore));
	if (region) {
		url.searchParams.set('region', region);
	}

	if (!get(interfacePreserveTranslation)) {
		const locale = getUserLocale();
		url.searchParams.set('hl', locale);
	}

	return url;
}

export class HTTPError {
	msg: string;
	response: Response;
	apiError?: string;

	constructor(msg: string, response: Response, apiError?: string) {
		this.msg = msg;
		this.response = response;
		this.apiError = apiError;
	}

	toString() {
		return this.msg;
	}
}

export async function fetchErrorHandle(response: Response): Promise<Response> {
	if (!response.ok) {
		let message = 'Internal error';
		let apiError: string | undefined;

		// Attempt to parse error.
		try {
			const json = await response.json();
			if (typeof json.error === 'string') apiError = json.error;
			message = json.errorBacktrace || json.error || json.message;
		} catch {
			// Continue regardless of error
		}

		throw new HTTPError(
			`${response.status} - ${response.statusText}\n${decodeURIComponent(response.url)}\n${message}`,
			response,
			apiError
		);
	}

	return response;
}

export function buildAuthHeaders(linked = false): { headers: Record<string, string> } {
	const auth = get(invidiousAuthStore);
	if (
		!linked &&
		auth?.instance &&
		auth.instance !== get(invidiousInstanceStore)?.replace(/\/$/, '')
	) {
		return { headers: {} };
	}
	const authToken = auth?.token ?? '';
	if (authToken.startsWith('SID=')) {
		// Browser fetch cannot set Cookie; the platform transport translates this header.
		const header = Capacitor.getPlatform() === 'android' ? '__sid_auth' : 'X-Invidious-SID';
		return { headers: { [header]: authToken } };
	} else {
		return { headers: { Authorization: `Bearer ${authToken}` } };
	}
}

/** The session's bearer header when `url` is on the backend's own origin, or `undefined`. */
export function buildSessionBearer(url: string | URL): string | undefined {
	return sessionBearerForUrl(url, sessionInput());
}

/**
 * Only the Android app and the file:// TV app need the bearer token: neither keeps a session
 * cookie for the instance. The web app sends the cookie, and the token never
 * leaves the backend's origin in either case.
 */
function sessionInput(): SessionBearerInput {
	return {
		backend: getMaterialiousBackendUrl(),
		token: get(authTokenStore),
		allowBearer: sessionIsBearer()
	};
}

/**
 * The Invidious fetch: the caller's request, with the session's bearer token
 * added when the URL is on the backend's own origin.
 */
export function fetchInvidious(
	url: string | URL,
	fetchOptions: RequestInit = {}
): Promise<Response> {
	const headers = withSessionBearer(fetchOptions.headers, url, sessionInput());
	if (headers === fetchOptions.headers) return fetch(url, fetchOptions);
	return fetch(url, { ...fetchOptions, headers });
}

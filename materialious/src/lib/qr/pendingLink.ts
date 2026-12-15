import { parseLinkUrl } from './linkUrl';

// A `/link` address opened while signed out: the query is kept for the length of
// the sign-in, then the page is opened again. Per tab, gone when the tab closes.
const KEY = 'pendingLink';

export function rememberPendingLink(search: string): void {
	try {
		if (parseLinkUrl(search)) sessionStorage.setItem(KEY, search);
	} catch {
		// Private mode: the person opens the address again after signing in.
	}
}

/** The query string of a link waiting for sign-in, once; null when there is none. */
export function takePendingLink(): string | null {
	try {
		const search = sessionStorage.getItem(KEY);
		sessionStorage.removeItem(KEY);
		return search && parseLinkUrl(search) ? search : null;
	} catch {
		return null;
	}
}

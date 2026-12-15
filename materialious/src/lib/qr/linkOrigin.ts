import { getMaterialiousBackendUrl } from '#lib/backend';
import { buildLinkUrl, type LinkKind } from './linkUrl';

/**
 * The address a QR code for `code` carries, on the server this device talks to
 * (a TV app on `file://` has no origin of its own, so it uses its backend's).
 */
export function linkUrlFor(kind: LinkKind, code: string): string {
	const origin =
		getMaterialiousBackendUrl() || (typeof location !== 'undefined' ? location.origin : '');
	return buildLinkUrl(origin, kind, code);
}

export function pageHidden(): boolean {
	return typeof document !== 'undefined' && document.hidden === true;
}

/** Calls `onVisible` whenever the page comes back; returns the way to stop. */
export function whenVisible(onVisible: () => void): () => void {
	if (typeof document === 'undefined') return () => {};
	const handler = () => {
		if (!document.hidden) onVisible();
	};
	document.addEventListener('visibilitychange', handler);
	return () => document.removeEventListener('visibilitychange', handler);
}

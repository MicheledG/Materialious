import shaka from 'shaka-player/dist/shaka-player.ui';

/**
 * Adds the Materialious session's `Authorization` to every request Shaka makes
 * for a URL on the backend's own origin — the DASH/HLS manifest and each
 * segment. The Android app's WebView keeps no session cookie for the instance,
 * so a gate in front of it would otherwise refuse the manifest. `sessionFor`
 * answers `undefined` for any other origin (and always on the web), so the
 * token never leaves the backend's origin.
 */
export function registerSessionBearerFilter(
	player: shaka.Player,
	sessionFor: (url: string) => string | undefined
): void {
	const networkingEngine = player.getNetworkingEngine();
	if (!networkingEngine) return;

	networkingEngine.registerRequestFilter((_type, request) => {
		const authorization = sessionFor(request.uris[0] ?? '');
		if (!authorization) return;
		if (Object.keys(request.headers).some((key) => key.toLowerCase() === 'authorization')) {
			return;
		}
		request.headers.Authorization = authorization;
	});
}

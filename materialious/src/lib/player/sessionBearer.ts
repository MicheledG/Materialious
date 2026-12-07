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

	// A manifest or segment the backend refuses while the player is mid-video
	// shows as a stall, not an error: which address was refused, and where the
	// request had got to, is what tells it apart from a dead SABR session.
	networkingEngine.registerResponseFilter((_type, response) => {
		if (response.status !== 401 && response.status !== 403) return;
		const requested = response.originalRequest?.uris[0] ?? response.uri;
		if (!sessionFor(requested)) return;
		console.warn('[SessionBearer] Backend refused the session', {
			status: response.status,
			requested,
			redirectedTo: response.uri !== requested ? response.uri : undefined
		});
	});
}

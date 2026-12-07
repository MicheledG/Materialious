// The address a native media element is given to fetch itself, kept free of
// Capacitor and the stores so it can be tested with plain `node --test`.
//
// Shaka's own requests carry the Android proxy session in a header. A `src`
// the element fetches itself (a cast receiver's stream, an HLS manifest the
// element plays) is a request made outside the page, which never passes
// through the player's request filter: the runtime refuses it without a
// token, so the token goes in its path instead, where the proxy reads it.

/** The `src` for the element, or `undefined` when there is no address it may be given. */
export function proxiedMediaUrl(
	url: string,
	proxyBase: string,
	isLocalProxy: boolean,
	token: string
): string | undefined {
	// A `data:` or `blob:` address is not fetched over the network.
	if (!url.startsWith('http')) return undefined;
	if (!isLocalProxy) return url;
	if (!token) return undefined;
	if (!url.startsWith(proxyBase)) return undefined;
	const rest = url.slice(proxyBase.length);
	// The proxy reads its target from the path's first segment on, and takes a
	// scheme-less one for http.
	return `${proxyBase}${token}/${rest}`;
}

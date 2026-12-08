// Stand-ins for the modules `src/lib/server/proxyTarget.ts` imports but this
// test does not exercise. Only what the module reads at load time is needed:
// an allow-list with nothing configured in it, and an error helper.
export const isOwnBackend = () => null;
export const configuredInstanceHosts = [];
export const upstreamFetch = () => {
	throw new Error('upstreamFetch is not used in this test');
};
export const WHITELIST_BASE_DOMAIN = '';
export const PUBLIC_DEFAULT_DEARROW_THUMBNAIL_INSTANCE = '';
export const PUBLIC_DEFAULT_DEARROW_INSTANCE = '';
export const PUBLIC_DEFAULT_INVIDIOUS_INSTANCE = '';
export const PUBLIC_DEFAULT_RETURNYTDISLIKES_INSTANCE = '';
export const PUBLIC_DEFAULT_API_EXTENDED_INSTANCE = '';
export const PUBLIC_DEFAULT_COMPANION_INSTANCE = '';
export const PROXY_TRUST_CA = '';
export class HttpError extends Error {
	constructor(status, body) {
		super(body);
		this.status = status;
	}
}
export const error = (status, body) => new HttpError(status, body);
export const USER_AGENT = 'materialious-test';

// The upstream debug log (`MATERIALIOUS_DEBUG_UPSTREAM`) reads its flag from the
// environment; the proxy under test never writes it.
export const upstreamDebugEnabled = () => false;
export const describeUpstreamRequest = () => ({});
export const describeUpstreamResponse = async () => ({});

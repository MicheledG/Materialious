import dns from 'node:dns';
import net from 'node:net';
import fs from 'node:fs';
import tls from 'node:tls';
import { Agent, fetch as undiciFetch } from 'undici';
import { PROXY_TRUST_CA } from '$app/env/private';
import {
	PUBLIC_DEFAULT_DEARROW_THUMBNAIL_INSTANCE,
	PUBLIC_DEFAULT_DEARROW_INSTANCE,
	PUBLIC_DEFAULT_INVIDIOUS_INSTANCE,
	PUBLIC_DEFAULT_RETURNYTDISLIKES_INSTANCE,
	PUBLIC_DEFAULT_API_EXTENDED_INSTANCE,
	PUBLIC_DEFAULT_COMPANION_INSTANCE
} from '$app/env/public';

// Hosts (with port) of the instances the operator configured explicitly.
// These commonly live on a private network next to Materialious (e.g. a
// Docker network), so they are the only targets allowed to resolve to
// private addresses.
export const configuredInstanceHosts: string[] = [
	PUBLIC_DEFAULT_DEARROW_THUMBNAIL_INSTANCE,
	PUBLIC_DEFAULT_DEARROW_INSTANCE,
	PUBLIC_DEFAULT_INVIDIOUS_INSTANCE,
	PUBLIC_DEFAULT_RETURNYTDISLIKES_INSTANCE,
	PUBLIC_DEFAULT_API_EXTENDED_INSTANCE,
	PUBLIC_DEFAULT_COMPANION_INSTANCE
]
	.filter((instance): instance is string => !!instance)
	.map((instance) => instance.replace(/^https?:\/\//, ''));

// Separate lists per family: Node's BlockList applies an IPv6 rule covering
// ::ffff:0:0/96 to every IPv4 address, which would block all of IPv4.
const blockedIpv4 = new net.BlockList();
const blockedIpv6 = new net.BlockList();

// Loopback, private, link-local, CGNAT, multicast, documentation and other
// special-purpose ranges that should never be reached through the proxy.
for (const [address, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4],
	['240.0.0.0', 4]
] as const) {
	blockedIpv4.addSubnet(address, prefix, 'ipv4');
}

// IPv4-mapped (::ffff:0:0/96) and well-known NAT64 (64:ff9b::/96) addresses
// are not listed here: they are judged by the IPv4 address they embed.
for (const [address, prefix] of [
	['::', 96], // unspecified, loopback and IPv4-compatible
	['64:ff9b:1::', 48], // local-use NAT64
	['100::', 64], // discard
	['2001::', 32], // Teredo
	['2001:db8::', 32], // documentation
	['2002::', 16], // 6to4
	['fc00::', 7], // unique local
	['fe80::', 10], // link-local
	['ff00::', 8] // multicast
] as const) {
	blockedIpv6.addSubnet(address, prefix, 'ipv6');
}

// Returns the IPv4 address carried by an IPv4-mapped or NAT64 IPv6 address,
// in either dotted (::ffff:1.2.3.4) or hex (::ffff:102:304) form.
function embeddedIpv4(address: string): string | null {
	const match =
		/^(?:::ffff:|64:ff9b::)(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(
			address
		);
	if (!match) return null;
	if (match[1]) return match[1];
	const high = parseInt(match[2], 16);
	const low = parseInt(match[3], 16);
	return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

export function isPrivateAddress(address: string): boolean {
	const family = net.isIP(address);
	if (family === 4) return blockedIpv4.check(address, 'ipv4');
	if (family === 6) {
		const ipv4 = embeddedIpv4(address);
		if (ipv4) return isPrivateAddress(ipv4);
		// Any other address in the mapped range is malformed; refuse it.
		if (/^::ffff:/i.test(address)) return true;
		return blockedIpv6.check(address, 'ipv6');
	}
	// Not an IP address at all: refuse rather than guess.
	return true;
}

class PrivateAddressError extends Error {
	code = 'EPRIVATEADDRESS';
}

// Used as the socket's DNS lookup, so the address that gets checked is the
// address that gets connected to. Checking in a separate step first would be
// open to DNS rebinding.
// Answers are kept for a minute: a watch page opens several connections to the same
// googlevideo host within a second, and each one waited for its own lookup. The check on
// private addresses runs on every answer, cached or not.
const LOOKUP_CACHE_MS = 60_000;
const lookupCache = new Map<string, { addresses: dns.LookupAddress[]; expires: number }>();

function lookupAll(
	hostname: string,
	options: dns.LookupOptions,
	done: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void
): void {
	const key = `${hostname}|${options.family ?? 0}`;
	const hit = lookupCache.get(key);
	if (hit && hit.expires > Date.now()) return done(null, hit.addresses);
	dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
		if (err) return done(err, []);
		const list = addresses as dns.LookupAddress[];
		if (lookupCache.size > 500) lookupCache.clear();
		lookupCache.set(key, { addresses: list, expires: Date.now() + LOOKUP_CACHE_MS });
		done(null, list);
	});
}

const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
	lookupAll(hostname, options, (err, addresses) => {
		if (err) return callback(err, '', 0);

		const allowed = addresses.filter((entry) => !isPrivateAddress(entry.address));
		if (allowed.length === 0) {
			return callback(
				new PrivateAddressError(`${hostname} resolves only to private addresses`),
				'',
				0
			);
		}

		if (options.all) {
			(callback as unknown as (err: null, addresses: dns.LookupAddress[]) => void)(null, allowed);
		} else {
			callback(null, allowed[0].address, allowed[0].family);
		}
	});
};

const trustedCa =
	PROXY_TRUST_CA && fs.existsSync(PROXY_TRUST_CA)
		? [fs.readFileSync(PROXY_TRUST_CA), ...tls.rootCertificates]
		: undefined;

// Node's built-in fetch only accepts dispatchers from its own bundled undici,
// so these Agents are always paired with the npm undici fetch below.
// A connection kept for 30 s instead of undici's 4: segment requests are spaced by how fast the
// buffer fills, and each one past the idle limit paid a new lookup, TCP and TLS handshake.
const keepAlive = { keepAliveTimeout: 30_000, keepAliveMaxTimeout: 120_000 };
const guardedAgent = new Agent({
	...keepAlive,
	connect: { lookup: guardedLookup, ...(trustedCa ? { ca: trustedCa } : {}) }
});
const trustedAgent = new Agent({
	...keepAlive,
	connect: trustedCa ? { ca: trustedCa } : {}
});

/**
 * Whether the proxy writes what it sends and receives (`MATERIALIOUS_DEBUG_UPSTREAM=1`).
 *
 * Read from the environment on every call, not at build time: the operator
 * switches it on in the deployed container to read a request from the server
 * log. The request's headers are written except the ones that carry a
 * credential (cookie, authorization, the query's signature stays in the
 * address, which is written in full and is what a refusal is about).
 */
export function upstreamDebugEnabled(): boolean {
	return process.env.MATERIALIOUS_DEBUG_UPSTREAM === '1';
}

const CREDENTIAL_HEADERS = new Set([
	'cookie',
	'authorization',
	'proxy-authorization',
	'x-invidious-sid'
]);

/** The request log line: method, host, path, and every header but the credentials. */
export function describeUpstreamRequest(
	method: string,
	target: URL,
	headers: Headers
): Record<string, unknown> {
	const shown: Record<string, string> = {};
	headers.forEach((value, name) => {
		shown[name.toLowerCase()] = CREDENTIAL_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value;
	});
	return {
		method,
		host: target.host,
		path: `${target.pathname}${target.search}`,
		headers: shown
	};
}

/** What a response said: its status, headers, and the start of its body. */
export async function describeUpstreamResponse(
	response: Pick<Response, 'status' | 'headers'> & { clone?: () => Response }
): Promise<Record<string, unknown>> {
	const shown: Record<string, string> = {};
	response.headers.forEach((value, name) => {
		const key = name.toLowerCase();
		shown[key] = CREDENTIAL_HEADERS.has(key) || key === 'set-cookie' ? '[redacted]' : value;
	});
	let preview: string | undefined;
	try {
		// A copy, so the body the route streams on is read by the client alone.
		const bytes = new Uint8Array(await (await response.clone!()).arrayBuffer());
		preview = Buffer.from(bytes.slice(0, 200)).toString('latin1');
	} catch {
		// A body that cannot be read twice still leaves the status and headers.
	}
	return { status: response.status, headers: shown, bodyStart: preview };
}

/** One line in the server log: the request the server made, and what came back. */
function writeUpstreamDebug(
	request: Record<string, unknown>,
	response: Record<string, unknown>
): void {
	console.info(`[proxy] ${JSON.stringify({ request, response })}`);
}

export type UpstreamResponse = Pick<Response, 'status' | 'headers' | 'body' | 'ok' | 'json'> & {
	headers: Headers & { getSetCookie(): string[] };
};

// fetch() for outbound requests made on behalf of users. Only hosts listed in
// configuredInstanceHosts may resolve to private addresses.
export async function upstreamFetch(url: URL, init: RequestInit = {}): Promise<UpstreamResponse> {
	const allowPrivate = configuredInstanceHosts.includes(url.host);

	// IP literals never go through DNS lookup, so check them here.
	const literal = url.hostname.replace(/^\[|\]$/g, '');
	if (!allowPrivate && net.isIP(literal) && isPrivateAddress(literal)) {
		throw new PrivateAddressError(`${url.host} is a private address`);
	}

	const request = {
		...(init as Parameters<typeof undiciFetch>[1]),
		dispatcher: allowPrivate ? trustedAgent : guardedAgent
	};
	const debug = upstreamDebugEnabled();
	const sent = debug
		? describeUpstreamRequest(
				request.method ?? 'GET',
				url,
				new Headers(request.headers as Record<string, string>)
			)
		: undefined;
	try {
		const response = await undiciFetch(url.toString(), request);
		if (sent) {
			writeUpstreamDebug(sent, await describeUpstreamResponse(response as unknown as Response));
		}
		return response as unknown as UpstreamResponse;
	} catch (err) {
		if (sent) writeUpstreamDebug(sent, { error: (err as Error)?.message });
		throw err;
	}
}

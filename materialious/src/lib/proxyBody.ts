// The client side of the app's own backend proxy: what a request becomes on
// its way there, and how its body travels (src/lib/proxyUrl.ts decides the
// address). Pure helpers only, so the route may import them too.

import {
	BODY_TYPE_PARAM,
	bodyTypeOf,
	contentTypeOf,
	withBodyType
} from './proxyUrl';

export { BODY_TYPE_PARAM, bodyTypeOf, contentTypeOf, withBodyType };

/** `bytes` copied into an `ArrayBuffer` of this realm, which a Blob takes. */
export function sameRealmBytes(bytes: Uint8Array): ArrayBuffer {
	const copy = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(copy).set(bytes);
	return copy;
}

/** A protocol body's own type, or the default when it names none. */
export function protocolBodyType(headers: Headers): string {
	return contentTypeOf(headers);
}

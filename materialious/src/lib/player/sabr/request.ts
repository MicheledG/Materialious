// What googlevideo needs on a SABR request, beyond its signed URL
// (src/lib/player/sabr/index.ts, docs/FORK.md "Playing through the backend
// proxy").
//
// The server ABR URL YouTube.js hands on is signed but bare: which client is
// playing, which playback it belongs to. googlevideo answers a request without
// them with `sabr.malformed_config` (a 31-byte UMP error part) and never sends
// media, so the SABR adapter is given the URL the web player itself would send.
//
// What it must not carry is a rewrite of what YouTube signed. `sparams` names
// the parameters the signature covers, and every one of them is there already:
// adding a name to that list (or reordering it) changes the string the server
// checks, and googlevideo answers the request with a bare `403` and an empty
// body — the refusal the live instance saw from the first SABR request on.
// `cpn` is not one of them: it travels as a parameter the signature does not
// cover, exactly as it did when it arrived.
//
// Pure, so it is unit tested with `node --test` (test/sabr-request.test.ts).

export interface SabrSessionParams {
	/** The playback's client playback nonce, as the player response was made. */
	cpn: string;
	/** The client that asked for the player response, e.g. `WEB`. */
	clientName: string;
	/** That client's version, e.g. `2.20261206.00.00`. */
	clientVersion: string;
	/** The visitor the player response was made for, if any. */
	visitorData?: string;
}

const CLIENT_NAME_IDS: Record<string, string> = {
	WEB: '1',
	MWEB: '2',
	ANDROID: '3',
	IOS: '5',
	TVHTML5: '7',
	ANDROID_VR: '28',
	VISIONOS: '101',
	WEB_EMBEDDED_PLAYER: '56'
};

/**
 * The server ABR URL as a player sends it: the signed query it came with, plus
 * the playback's nonce and the UMP flags (`ump`, `sip`) a media request needs
 * to be answered as one.
 *
 * Setting a value replaces any the URL already had, so the result is the same
 * however often the URL is built again, and `sparams` is left exactly as
 * YouTube signed it.
 */
export function sabrStreamingUrl(serverAbrUrl: string, cpn: string): string {
	const url = new URL(serverAbrUrl);

	url.searchParams.set('cpn', cpn);
	url.searchParams.set('ump', '1');
	url.searchParams.set('sip', '1');

	return url.toString();
}

/**
 * The headers a SABR request carries: the client it is made for, and the
 * visitor the session holds. A `file://` page cannot send them itself.
 */
export function sabrRequestHeaders(params: SabrSessionParams): Record<string, string> {
	const headers: Record<string, string> = {
		'X-Youtube-Client-Version': params.clientVersion
	};
	const clientNameId = CLIENT_NAME_IDS[params.clientName];
	if (clientNameId) headers['X-Youtube-Client-Name'] = clientNameId;
	if (params.visitorData) headers['X-Goog-Visitor-Id'] = params.visitorData;
	return headers;
}

// The address a QR code carries: `<origin>/link?c=<code>&k=<kind>`. It holds the
// short-lived code the screen already shows, and the kind of flow the code
// belongs to; nothing else. Keys, tokens and names never go in the address:
// the opening device learns them from the server, after it has signed in.

/** `q`: a Quick Connect sign-in code. `p`: the code that links a phone to a TV remote. */
export type LinkKind = 'q' | 'p';

export const LINK_PATH = '/link';

const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** Upper case, no separators, look-alikes folded: how both servers read a typed code. */
export function normalizeLinkCode(code: string): string {
	return code
		.toUpperCase()
		.replace(/[^0-9A-Z]/g, '')
		.replace(/[IL]/g, '1')
		.replace(/O/g, '0');
}

export function buildLinkUrl(origin: string, kind: LinkKind, code: string): string {
	const base = origin.replace(/\/+$/, '');
	return `${base}${LINK_PATH}?c=${encodeURIComponent(normalizeLinkCode(code))}&k=${kind}`;
}

/** The kind and code of a `/link` address (or just its query string); null for anything else. */
export function parseLinkUrl(input: string): { kind: LinkKind; code: string } | null {
	let query = input;
	const mark = input.indexOf('?');
	if (mark >= 0) query = input.slice(mark + 1);
	const hash = query.indexOf('#');
	if (hash >= 0) query = query.slice(0, hash);

	const params = new URLSearchParams(query);
	const kind = params.get('k');
	const code = normalizeLinkCode(params.get('c') || '');
	if (kind !== 'q' && kind !== 'p') return null;
	if (!CODE_PATTERN.test(code)) return null;
	return { kind, code };
}

/** `ABCD-EFGH`, the way a code is read aloud and typed. */
export function formatCode(code: string): string {
	return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

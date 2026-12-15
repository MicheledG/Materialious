/**
 * The asset URLs a visit has already loaded that the service worker should keep: content-hashed
 * chunks and styles, and the font.
 */
export function urlsToKeep(names: string[], origin: string): string[] {
	const keep = new Set<string>();
	for (const name of names) {
		let url: URL;
		try {
			url = new URL(name, origin);
		} catch {
			continue;
		}
		if (
			url.origin === origin &&
			(url.pathname.startsWith('/_app/immutable/') || url.pathname === '/inter.ttf')
		)
			keep.add(url.pathname);
	}
	return [...keep];
}

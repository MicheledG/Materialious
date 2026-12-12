// iPad landscape: the page was seen laid out at the portrait width (about 834 css px) inside a
// 1194 px window, on a fresh load and after a rotation (Chrome for iOS, WebKit). No rule of the
// app pins a width (nothing reads screen.width, no max-width on the shell, no cached 100vw), so
// the cause is in how WebKit sizes the layout viewport. `/diag` and `?diag=1` log the numbers.
//
// The earlier fix always re-applied the viewport meta on iOS and did not help, and it may have
// made things worse (it rewrites the meta of a page that is already laid out correctly). It is
// now opt-in, next to a second candidate, chosen with `?vpfix=<mode>` (kept in localStorage,
// `?vpfix=off` clears it):
//   off    (default) nothing touches the viewport;
//   sync   the earlier nudge: re-apply the meta with `maximum-scale=1` when the layout width
//          differs from the visual viewport;
//   force  size the layout to the visual viewport: an explicit `width=<px>` in the meta, then,
//          if the layout is still narrower, a pixel width on <html>.
const LAYOUT_WIDTH_SLACK = 2;
const STORAGE_KEY = 'viewportFix';

export type ViewportFixMode = 'off' | 'sync' | 'force';

export function readViewportFixMode(): ViewportFixMode {
	try {
		const fromQuery = new URLSearchParams(location.search).get('vpfix');
		if (fromQuery === 'off') localStorage.removeItem(STORAGE_KEY);
		else if (fromQuery === 'sync' || fromQuery === 'force') {
			localStorage.setItem(STORAGE_KEY, fromQuery);
		}
		const stored = localStorage.getItem(STORAGE_KEY);
		return stored === 'sync' || stored === 'force' ? stored : 'off';
	} catch {
		return 'off';
	}
}

function visualWidth(): number {
	const viewport = window.visualViewport;
	return viewport ? viewport.width * viewport.scale : window.innerWidth;
}

function isStale(): boolean {
	return Math.abs(document.documentElement.clientWidth - visualWidth()) > LAYOUT_WIDTH_SLACK;
}

export function syncViewportOnRotation(): () => void {
	const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
	const mode = readViewportFixMode();
	if (mode === 'off' || !meta || !/iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent)) {
		return () => {};
	}
	// Chrome for iOS (CriOS) shows the narrow band and Safari does not, so the meta rewrite of
	// `sync` stays away from it; `force` is the candidate meant for it.
	if (mode === 'sync' && /CriOS/.test(navigator.userAgent)) return () => {};
	const content = meta.content;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const nudge = () => {
		if (!isStale()) return;
		meta.content = `${content}, maximum-scale=1`;
		requestAnimationFrame(() => (meta.content = content));
	};

	const force = () => {
		const html = document.documentElement;
		if (!isStale()) {
			if (html.style.width) html.style.width = '';
			return;
		}
		meta.content = content.replace(/width=[^,]+/, `width=${Math.round(visualWidth())}`);
		setTimeout(() => {
			if (isStale()) html.style.width = `${Math.round(visualWidth())}px`;
		}, 120);
	};

	const run = mode === 'force' ? force : nudge;
	const schedule = () => {
		clearTimeout(timer);
		run();
		timer = setTimeout(run, 350);
	};

	schedule();
	window.addEventListener('orientationchange', schedule);
	window.addEventListener('resize', schedule);
	window.visualViewport?.addEventListener('resize', schedule);
	return () => {
		clearTimeout(timer);
		window.removeEventListener('orientationchange', schedule);
		window.removeEventListener('resize', schedule);
		window.visualViewport?.removeEventListener('resize', schedule);
	};
}

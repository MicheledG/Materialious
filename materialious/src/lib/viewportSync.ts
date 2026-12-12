// iOS WebKit (every browser on an iPad, Chrome included) can keep the layout viewport of the
// previous orientation after a rotation: the page stays at the portrait width with an empty band
// beside it, though every CSS rule and listener of the page is reactive. Re-applying the viewport
// meta makes WebKit measure the viewport again. The events arrive late on iOS, so the nudge runs
// on `orientationchange`, on `resize` and on `visualViewport` changes, and once more after the
// rotation animation.
const LAYOUT_WIDTH_SLACK = 2;

export function syncViewportOnRotation(): () => void {
	const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
	if (!meta || !/iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent)) return () => {};
	const content = meta.content;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const stale = () => {
		const viewport = window.visualViewport;
		const real = viewport ? viewport.width * viewport.scale : window.innerWidth;
		return Math.abs(document.documentElement.clientWidth - real) > LAYOUT_WIDTH_SLACK;
	};
	const nudge = () => {
		if (!stale()) return;
		meta.content = `${content}, maximum-scale=1`;
		requestAnimationFrame(() => (meta.content = content));
	};
	const schedule = () => {
		clearTimeout(timer);
		nudge();
		timer = setTimeout(nudge, 350);
	};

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

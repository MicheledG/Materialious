// Layout measurements for the width diagnostic. Browser only.
import { LAYOUT_BREAKPOINTS } from './breakpoints';

type Box = { width: number; left: number; right: number; display: string; position: string };

function box(selector: string): Box | null {
	const element = document.querySelector(selector);
	if (!element) return null;
	const rect = element.getBoundingClientRect();
	const style = getComputedStyle(element);
	return {
		width: Math.round(rect.width * 10) / 10,
		left: Math.round(rect.left * 10) / 10,
		right: Math.round(rect.right * 10) / 10,
		display: style.display,
		position: style.position
	};
}

export function collectDiag(trigger: string): Record<string, unknown> {
	const viewport = window.visualViewport;
	const media: Record<string, boolean> = {};
	for (const query of LAYOUT_BREAKPOINTS) media[query] = window.matchMedia(query).matches;
	const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
	return {
		trigger,
		at: new Date().toISOString(),
		url: location.origin + location.pathname,
		innerWidth: window.innerWidth,
		innerHeight: window.innerHeight,
		outerWidth: window.outerWidth,
		outerHeight: window.outerHeight,
		clientWidth: document.documentElement.clientWidth,
		clientHeight: document.documentElement.clientHeight,
		bodyClientWidth: document.body.clientWidth,
		visualViewport: viewport
			? {
					width: viewport.width,
					height: viewport.height,
					scale: viewport.scale,
					offsetLeft: viewport.offsetLeft,
					pageLeft: viewport.pageLeft
				}
			: null,
		screen: {
			width: screen.width,
			height: screen.height,
			availWidth: screen.availWidth,
			availHeight: screen.availHeight,
			orientation: screen.orientation?.type ?? null
		},
		devicePixelRatio: window.devicePixelRatio,
		viewportMeta: meta?.content ?? null,
		htmlStyleWidth: document.documentElement.style.width || null,
		ua: navigator.userAgent,
		chromeIos: /CriOS/.test(navigator.userAgent),
		platform: navigator.platform,
		maxTouchPoints: navigator.maxTouchPoints,
		standalone: (navigator as unknown as { standalone?: boolean }).standalone ?? null,
		displayMode: window.matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser',
		fix: localStorage.getItem('viewportFix'),
		boxes: {
			html: box('html'),
			body: box('body'),
			main: box('main'),
			topBar: box('nav.top'),
			navRail: box('#left-nav')
		},
		media
	};
}

export async function postDiag(trigger: string): Promise<Record<string, unknown>> {
	const data = collectDiag(trigger);
	try {
		await fetch('/api/diag', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(data),
			keepalive: true
		});
	} catch {
		// The overlay still shows the numbers.
	}
	return data;
}

/** `?diag=1` on any page: post after load and after every resize or rotation. */
export function startDiagFromQuery(): () => void {
	if (new URLSearchParams(location.search).get('diag') !== '1') return () => {};
	let timer: ReturnType<typeof setTimeout> | undefined;
	const later = (trigger: string) => {
		clearTimeout(timer);
		timer = setTimeout(() => void postDiag(trigger), 400);
	};
	const onResize = () => later('resize');
	const onOrientation = () => later('orientationchange');
	later('load');
	window.addEventListener('resize', onResize);
	window.addEventListener('orientationchange', onOrientation);
	window.visualViewport?.addEventListener('resize', onResize);
	return () => {
		clearTimeout(timer);
		window.removeEventListener('resize', onResize);
		window.removeEventListener('orientationchange', onOrientation);
		window.visualViewport?.removeEventListener('resize', onResize);
	};
}

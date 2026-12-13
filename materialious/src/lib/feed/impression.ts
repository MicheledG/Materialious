import { reportVisible } from './feedActions';

/** Svelte action: reports how much of the card is on screen; the tracker counts 50 % for one second. */
export function impression(node: HTMLElement, args: { videoId: string; channelId: string }) {
	let current = args;
	let ratio = 0;
	let tick: ReturnType<typeof setInterval> | undefined;
	const report = () => current.videoId && reportVisible(current.videoId, current.channelId, ratio);
	if (typeof IntersectionObserver === 'undefined') return {};
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) ratio = entry.intersectionRatio;
			report();
			if (ratio >= 0.5 && !tick) tick = setInterval(report, 250);
			if (ratio < 0.5 && tick) {
				clearInterval(tick);
				tick = undefined;
			}
		},
		{ threshold: [0, 0.25, 0.5, 0.75, 1] }
	);
	observer.observe(node);
	return {
		update(next: { videoId: string; channelId: string }) {
			current = next;
		},
		destroy() {
			observer.disconnect();
			clearInterval(tick);
		}
	};
}

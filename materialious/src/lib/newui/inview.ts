import type { Action } from 'svelte/action';

/**
 * Calls `callback` whenever the node comes into view (with a margin below the
 * screen), the way a feed keeps loading while it is scrolled. Put it in a
 * `{#key}` that changes after each load to be called again while still in view.
 */
export const inview: Action<HTMLElement, () => void> = (node, callback) => {
	let current = callback;
	const observer = new IntersectionObserver(
		(entries) => {
			if (entries.some((entry) => entry.isIntersecting)) current?.();
		},
		{ rootMargin: '0px 0px 400px 0px' }
	);
	observer.observe(node);
	return {
		update(next) {
			current = next;
		},
		destroy() {
			observer.disconnect();
		}
	};
};

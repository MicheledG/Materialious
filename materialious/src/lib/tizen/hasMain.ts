import { isFileOrigin } from '#lib/backend';

/**
 * The class on every parent of a `<main>`. beer.css lays the page out on
 * `:has(>main)` (grid areas for the side rail, the top bar and the content),
 * which Chromium 69 cannot read; the Tizen build's stylesheets name this class
 * in its place (`scripts/tizenBundle.mjs`, `lowerSelectorLists`).
 */
export const HAS_MAIN_CLASS = 'tz-has-main';

let installed = false;

function mark(): void {
	for (const main of document.querySelectorAll('main')) {
		main.parentElement?.classList.add(HAS_MAIN_CLASS);
	}
}

/** Keeps the class on the parents of every `<main>` as the page changes. */
export function installHasMain(): void {
	if (installed || !isFileOrigin() || typeof MutationObserver === 'undefined') return;
	installed = true;

	let pending = false;
	new MutationObserver(() => {
		if (pending) return;
		pending = true;
		requestAnimationFrame(() => {
			pending = false;
			mark();
		});
	}).observe(document.documentElement, { childList: true, subtree: true });
	mark();
}

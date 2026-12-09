// Moving focus with the arrows of a Samsung remote.
//
// A Tizen web engine does not move focus on an arrow key (Android's WebView
// does, which is why the TV interface leaves it alone). This listens for the
// arrows on the window, after the page's own handlers had their say, and moves
// focus to the nearest focusable in that direction.
import { getNextFocus } from '@bbc/tv-lrud-spatial';

import { isTizenSelectKey } from './keys';

const ARROW_KEY_CODES = [37, 38, 39, 40];
const LEFT = 37;
const RIGHT = 39;

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** The arrow's key code of a key event, or none for any other key. */
export function arrowKeyCode(event: { keyCode?: number; key?: string }): number | undefined {
	const byName: Record<string, number> = {
		ArrowLeft: 37,
		ArrowUp: 38,
		ArrowRight: 39,
		ArrowDown: 40
	};
	const code = event.keyCode ?? (event.key ? byName[event.key] : undefined);
	return code !== undefined && ARROW_KEY_CODES.includes(code) ? code : undefined;
}

const TEXT_INPUT_TYPES = ['text', 'search', 'password', 'email', 'url', 'tel', 'number'];

/** Whether left and right belong to the caret of this element. */
export function movesCaret(element: Element | null): boolean {
	if (!element) return false;
	if (element instanceof HTMLTextAreaElement) return true;
	if (element instanceof HTMLInputElement) {
		return !element.readOnly && TEXT_INPUT_TYPES.includes(element.type);
	}
	return element instanceof HTMLElement && element.isContentEditable;
}

function visible(element: HTMLElement): boolean {
	const box = element.getBoundingClientRect();
	return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
}

function firstFocusable(scope: ParentNode): HTMLElement | undefined {
	return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).find(
		(element) => visible(element) && !element.closest('.lrud-ignore')
	);
}

function focusTo(element: HTMLElement): void {
	element.focus({ preventScroll: true });
	element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Whether Enter on this element is the element's own business (typing, picking). */
function keepsEnter(element: HTMLElement): boolean {
	if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
	if (element instanceof HTMLInputElement) return TEXT_INPUT_TYPES.includes(element.type);
	return element.isContentEditable;
}

/**
 * The remote's OK button. A Tizen engine does not always turn it into a click, so
 * the focused element is clicked here; an anchor to a hash route is followed by
 * hand when the click was not taken by the router.
 */
function activate(event: KeyboardEvent): void {
	const element = document.activeElement as HTMLElement | null;
	if (!element || element === document.body || keepsEnter(element)) return;
	// The watch page binds Enter itself.
	if (location.hash.startsWith('#/tv/')) return;

	event.preventDefault();
	if (event.repeat) return;

	const anchor = element.closest('a[href]') as HTMLAnchorElement | null;
	const href = anchor?.getAttribute('href');
	const before = location.href;
	const proceeded = element.dispatchEvent(
		new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
	);
	if (proceeded && href && href.startsWith('#') && location.href === before) {
		location.hash = href;
	}
}

function onKeyDown(event: KeyboardEvent): void {
	if (!event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey) {
		if (isTizenSelectKey(event) && arrowKeyCode(event) === undefined) {
			activate(event);
			return;
		}
	}
	if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
		return;
	}
	const code = arrowKeyCode(event);
	if (code === undefined) return;

	const active = document.activeElement as HTMLElement | null;
	if ((code === LEFT || code === RIGHT) && movesCaret(active)) return;

	// An open dialog holds focus: nothing behind it is reachable.
	const dialogs = document.querySelectorAll<HTMLElement>('dialog[open]');
	const scope = dialogs.length > 0 ? dialogs[dialogs.length - 1] : undefined;

	// With nothing focused the app's own handler lands on the first card of the page;
	// this one only takes over inside a dialog, or on a page that has no such handler.
	const lost = !active || active === document.body || (scope && !scope.contains(active));
	if (lost && !scope && document.getElementById('main-content')) return;
	const target = lost
		? firstFocusable(scope ?? document)
		: ((getNextFocus(active, code, scope) as HTMLElement | undefined) ?? undefined);
	if (!target) return;

	event.preventDefault();
	focusTo(target);
}

let installed = false;

/** Listens for the remote's arrows for the life of the page. */
export function installTizenSpatialNavigation(): void {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	window.addEventListener('keydown', onKeyDown);
}

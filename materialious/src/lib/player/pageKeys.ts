// Whether a key press is meant for the page or a focused control rather than the video.

// Lists, menus and dialogs move with the arrows, Home and End.
const NAVIGABLE = [
	'menu',
	'menuitem',
	'menuitemcheckbox',
	'menuitemradio',
	'listbox',
	'option',
	'tablist',
	'tab',
	'radiogroup',
	'radio',
	'slider',
	'dialog',
	'alertdialog'
]
	.map((role) => `[role="${role}"]`)
	.join(', ');

// Space presses these.
const PRESSABLE = `${NAVIGABLE}, button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"]`;

const PAGE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * As on YouTube: from the mini player Space, the arrows, Home and End act on the page; on the watch
 * page they still do when a control that takes them has the focus. Other shortcuts are the player's.
 */
export function keyBelongsToPage(
	event: { key: string; target: unknown },
	inMiniPlayer: boolean
): boolean {
	const space = event.key === ' ';
	if (!space && !PAGE_KEYS.includes(event.key)) return false;
	if (inMiniPlayer) return true;
	const target = event.target as { closest?: (selector: string) => unknown } | null;
	return !!target?.closest?.(space ? PRESSABLE : NAVIGABLE);
}

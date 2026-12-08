/** The part of a dialog the back button needs. */
type OpenDialog = { id: string; close: () => void };

/**
 * Closes the most recently opened dialog, so the Android back button dismisses
 * an open overlay (settings, queue, watch party) before it navigates or exits.
 * Returns whether a dialog was closed. `toggle` is the UI library's own way to
 * close a dialog, which also removes the overlay it drew; a dialog without an
 * id falls back to the native `close()`.
 */
export function closeTopmostDialog(
	root: { querySelectorAll: (selector: string) => ArrayLike<OpenDialog> },
	toggle: (selector: string) => void
): boolean {
	const open = root.querySelectorAll('dialog[open]');
	const top = open[open.length - 1];
	if (!top) return false;

	if (top.id) toggle(`#${top.id}`);
	else top.close();
	return true;
}

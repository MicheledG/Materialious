/** What lies open over a page: Back and Escape close it and leave the page itself. */
export const OVERLAYS = ['dialog', 'alert-dialog', 'sheet', 'dropdown-menu', 'select', 'popover']
	.map((kind) => `[data-slot='${kind}-content'][data-state='open']`)
	.join();

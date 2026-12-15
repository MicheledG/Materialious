import { toast } from 'svelte-sonner';

// The new interface's toasts: stock Sonner behind the app's toast helper
// (`#lib/components/Toast.svelte`), which loads this file only with the switch on.
export interface SonnerToast {
	id?: string | number;
	text: string;
	/** Material icon name used by the old toasts; picks the Sonner variant. */
	icon?: string;
	action?: { text?: string; run: (event: MouseEvent) => void };
	/** Milliseconds; 0 keeps the toast until it is removed. */
	closeDelay?: number;
}

const ERROR_ICONS = new Set(['error', 'wifi_off', 'close']);
const SUCCESS_ICONS = new Set(['done', 'download_done']);

// One notice at a time: a new one replaces the one on screen.
export function showSonner(data: SonnerToast): void {
	toast.dismiss();
	const options = {
		id: data.id,
		duration: data.closeDelay === 0 ? Number.POSITIVE_INFINITY : data.closeDelay,
		action: data.action?.text
			? {
					label: data.action.text,
					onClick: (event: MouseEvent) => data.action?.run(event)
				}
			: undefined
	};
	if (data.icon && ERROR_ICONS.has(data.icon)) toast.error(data.text, options);
	else if (data.icon && SUCCESS_ICONS.has(data.icon)) toast.success(data.text, options);
	else toast(data.text, options);
}

export function dismissSonner(id: string | number): void {
	toast.dismiss(id);
}

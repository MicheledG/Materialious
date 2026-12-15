import { writable } from 'svelte/store';

/** Whether the keyboard shortcuts dialog is open: the `?` key and the profile menu set it. */
export const shortcutsOpen = writable(false);

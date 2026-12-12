/** The side panels the layout owns: what the header (or the phone's profile menu) offers to open. */
export interface ShellTools {
	queueCount: number;
	onQueue: () => void;
	/** Only where a Materialious backend can host a room. */
	watchParty?: { active: boolean; onOpen: () => void };
	/** Only where a Materialious backend can relay to a TV. */
	remote?: { active: boolean; onOpen: () => void };
	/** Only for a signed-in Invidious account. */
	notifications?: { count: number; onOpen: () => void };
}

export function countLabel(count: number): string {
	return count > 99 ? '99+' : String(count);
}

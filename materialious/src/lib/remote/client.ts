import { backendFetch } from '#lib/api/backend/request';
import type { Command, ReceiverInfo } from './protocol';

// The phone's side of the relay: plain requests. The streams are in stream.ts.

const BASE = '/api/user/remote';

export async function listReceivers(): Promise<ReceiverInfo[]> {
	try {
		const response = await backendFetch(`${BASE}/receivers`, { cache: 'no-store' });
		if (!response.ok) return [];
		const body = (await response.json()) as { receivers?: ReceiverInfo[] };
		return Array.isArray(body.receivers) ? body.receivers : [];
	} catch {
		return [];
	}
}

export type PairOutcome =
	| { ok: true; id: string; name: string }
	| { ok: false; reason: 'invalid' | 'limited' | 'network' };

export async function pairWithCode(code: string): Promise<PairOutcome> {
	try {
		const response = await backendFetch(`${BASE}/pair`, {
			method: 'POST',
			body: JSON.stringify({ code })
		});
		if (response.ok) {
			const body = (await response.json()) as { id: string; name: string };
			return { ok: true, id: body.id, name: body.name };
		}
		return { ok: false, reason: response.status === 429 ? 'limited' : 'invalid' };
	} catch {
		return { ok: false, reason: 'network' };
	}
}

export async function postCommand(
	receiverId: string,
	command: Command,
	from: string
): Promise<boolean> {
	try {
		const response = await backendFetch(
			`${BASE}/session/${encodeURIComponent(receiverId)}/command?from=${encodeURIComponent(from)}`,
			{ method: 'POST', body: JSON.stringify(command) }
		);
		return response.ok;
	} catch {
		return false;
	}
}

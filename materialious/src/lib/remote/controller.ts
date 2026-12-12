import { get, writable } from 'svelte/store';
import { listReceivers, pairWithCode, postCommand, type PairOutcome } from './client';
import {
	idleState,
	stateSchema,
	type Command,
	type ReceiverInfo,
	type RemoteState
} from './protocol';
import { openEventStream, type EventStream, type StreamStatus } from './stream';

// The phone/browser side: which TV is connected, its last state, and the
// commands. State only ever comes from the receiver's stream.

export type RemoteLink = 'off' | 'connecting' | 'live' | 'offline';

export interface RemoteSession {
	link: RemoteLink;
	receiver: { id: string; name: string } | null;
	state: RemoteState;
	/** When `state` was received, to interpolate the position between updates. */
	stateAt: number;
	receivers: ReceiverInfo[];
}

const STORAGE_KEY = 'remoteReceiver';

export const remoteSession = writable<RemoteSession>({
	link: 'off',
	receiver: null,
	state: idleState,
	stateAt: 0,
	receivers: []
});

let stream: EventStream | undefined;

function deviceLabel(): string {
	if (typeof navigator === 'undefined') return 'Browser';
	return /Mobi|Android/i.test(navigator.userAgent) ? 'Phone' : 'Browser';
}

function remember(receiver: { id: string; name: string } | null) {
	try {
		if (receiver) localStorage.setItem(STORAGE_KEY, JSON.stringify(receiver));
		else localStorage.removeItem(STORAGE_KEY);
	} catch {
		// Private mode: the connection simply is not remembered.
	}
}

export function rememberedReceiver(): { id: string; name: string } | null {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const value = JSON.parse(raw) as { id?: unknown; name?: unknown };
		return typeof value.id === 'string' && typeof value.name === 'string'
			? { id: value.id, name: value.name }
			: null;
	} catch {
		return null;
	}
}

export async function refreshReceivers(): Promise<ReceiverInfo[]> {
	const receivers = await listReceivers();
	remoteSession.update((session) => ({ ...session, receivers }));
	return receivers;
}

function onStatus(status: StreamStatus) {
	remoteSession.update((session) => {
		if (status === 'live') return session.link === 'off' ? session : { ...session, link: 'live' };
		if (status === 'connecting') return { ...session, link: 'connecting' };
		if (status === 'reconnecting') return { ...session, link: 'offline' };
		return { ...session, link: 'off', receiver: null };
	});
	// The TV is gone or the link was revoked: forget it.
	if (status === 'gone' || status === 'denied') remember(null);
}

function onEvent(payload: unknown) {
	if (typeof payload !== 'object' || payload === null) return;
	const message = payload as { event?: string; state?: unknown };
	if (message.event === 'state') {
		const parsed = stateSchema.safeParse(message.state);
		if (!parsed.success) return;
		remoteSession.update((session) => ({
			...session,
			link: 'live',
			state: parsed.data,
			stateAt: Date.now()
		}));
	} else if (message.event === 'offline') {
		remoteSession.update((session) => ({ ...session, link: 'offline' }));
	}
}

/** Starts controlling a TV. Replaces any previous connection. */
export function connectReceiver(receiver: { id: string; name: string }): void {
	stream?.close();
	remember(receiver);
	remoteSession.update((session) => ({
		...session,
		link: 'connecting',
		receiver,
		state: idleState,
		stateAt: Date.now()
	}));
	stream = openEventStream(
		`/api/user/remote/session/${encodeURIComponent(receiver.id)}?name=${encodeURIComponent(deviceLabel())}`,
		onEvent,
		onStatus
	);
}

export function disconnectReceiver(): void {
	stream?.close();
	stream = undefined;
	remember(null);
	remoteSession.update((session) => ({
		...session,
		link: 'off',
		receiver: null,
		state: idleState
	}));
}

/** Reconnects to the TV this device last controlled, if the server still lists it. */
export async function resumeReceiver(): Promise<void> {
	if (get(remoteSession).receiver) return;
	const last = rememberedReceiver();
	if (!last) return;
	const receivers = await refreshReceivers();
	const found = receivers.find((entry) => entry.id === last.id);
	if (found) connectReceiver({ id: found.id, name: found.name });
	else remember(null);
}

export async function sendRemoteCommand(command: Command): Promise<boolean> {
	const { receiver } = get(remoteSession);
	if (!receiver) return false;
	return postCommand(receiver.id, command, deviceLabel());
}

export async function linkWithCode(code: string): Promise<PairOutcome> {
	const outcome = await pairWithCode(code);
	if (outcome.ok) {
		await refreshReceivers();
		connectReceiver({ id: outcome.id, name: outcome.name });
	}
	return outcome;
}

/** Sends a video to the connected TV; false when no TV is connected. */
export function playOnTv(
	videoId: string,
	options: { playlistId?: string | null; startTime?: number } = {}
): Promise<boolean> {
	const command: Command = { type: 'load', videoId };
	if (options.playlistId) command.playlistId = options.playlistId.slice(0, 64);
	if (options.startTime && options.startTime > 0) command.startTime = Math.floor(options.startTime);
	return sendRemoteCommand(command);
}

/** Whether the remote sheet is open; the layout renders it, anything can ask for it. */
export const remoteSheetOpen = writable(false);

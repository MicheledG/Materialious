import { writable, type Readable } from 'svelte/store';
import { backendFetch } from '#lib/api/backend/request';
import { commandSchema, idleState, type Command, type RemoteState } from './protocol';
import { openEventStream, type EventStream, type StreamStatus } from './stream';

// The TV's side of the relay: keeps the receiver stream open, hands each command
// to whatever player is on screen, and publishes that player's state. Written
// for Chromium 69: no optional chaining, no object spread of unknown shapes.

/** What the TV's player offers the remote. */
export interface PlayerAdapter {
	snapshot(): RemoteState;
	exec(command: Command): void;
}

/** What the app does when a command arrives and no player is open. */
export interface ReceiverHost {
	idle(command: Command): void;
	/** A controller attached; its name is for a moment's notice on screen. */
	controllerJoined?(name: string): void;
	/** Who sent the command about to be executed (the server sets it from the session). */
	commandFrom?(name: string): void;
}

export interface ReceiverStatus {
	link: StreamStatus;
	/** How many other accounts are linked with a code. */
	links: number;
}

const BASE = '/api/user/remote';
const PUBLISH_EVERY_MS = 1000;
const MIN_GAP_MS = 150;

export class RemoteReceiver {
	private readonly deviceId: string;
	private readonly name: string;
	private readonly host: ReceiverHost;
	private adapter: PlayerAdapter | null = null;
	private stream: EventStream | undefined;
	private timer: ReturnType<typeof setInterval> | undefined;
	private lastSent = '';
	private lastSentAt = 0;
	private pending: ReturnType<typeof setTimeout> | undefined;
	private readonly store = writable<ReceiverStatus>({ link: 'connecting', links: 0 });
	readonly status: Readable<ReceiverStatus> = { subscribe: this.store.subscribe };

	constructor(deviceId: string, name: string, host: ReceiverHost) {
		this.deviceId = deviceId;
		this.name = name;
		this.host = host;
	}

	start(): void {
		if (this.stream) return;
		const url =
			BASE + '/receiver?id=' + encodeURIComponent(this.deviceId) + '&name=' + encodeURIComponent(this.name);
		this.stream = openEventStream(
			url,
			(payload) => this.onEvent(payload),
			(link) => this.onStatus(link)
		);
		this.timer = setInterval(() => this.publish(false), PUBLISH_EVERY_MS);
	}

	stop(): void {
		if (this.stream) this.stream.close();
		this.stream = undefined;
		if (this.timer) clearInterval(this.timer);
		if (this.pending) clearTimeout(this.pending);
	}

	/** The player on screen, or null when it closes. Returns the way to release it. */
	setAdapter(adapter: PlayerAdapter | null): () => void {
		this.adapter = adapter;
		this.changed();
		return () => {
			if (this.adapter === adapter) {
				this.adapter = null;
				this.changed();
			}
		};
	}

	/** The player's state moved: publish soon. */
	changed(): void {
		if (this.pending) return;
		const wait = Math.max(0, MIN_GAP_MS - (Date.now() - this.lastSentAt));
		this.pending = setTimeout(() => {
			this.pending = undefined;
			this.publish(true);
		}, wait);
	}

	private onStatus(link: StreamStatus): void {
		this.store.update((status) => ({ ...status, link }));
		// A fresh stream starts the receiver on the server with the idle state.
		if (link === 'live') {
			this.lastSent = '';
			this.changed();
		}
	}

	private onEvent(payload: unknown): void {
		if (typeof payload !== 'object' || payload === null) return;
		const message = payload as { event?: string; command?: unknown; count?: unknown };
		if (message.event === 'links' && typeof message.count === 'number') {
			const count = message.count;
			this.store.update((status) => ({ ...status, links: count }));
		} else if (message.event === 'controller') {
			const name = (message as { name?: unknown }).name;
			if (typeof name === 'string' && this.host.controllerJoined) this.host.controllerJoined(name);
		} else if (message.event === 'command') {
			// The server already validated it; a receiver still never trusts the wire.
			const parsed = commandSchema.safeParse(message.command);
			if (!parsed.success) return;
			const sender = (message as { from?: unknown }).from;
			if (typeof sender === 'string' && this.host.commandFrom) this.host.commandFrom(sender);
			if (this.adapter) this.adapter.exec(parsed.data);
			else this.host.idle(parsed.data);
			this.changed();
		}
	}

	private publish(force: boolean): void {
		const state = this.adapter ? this.adapter.snapshot() : idleState;
		const body = JSON.stringify(state);
		// Position moves while playing, so a playing state is sent each tick.
		if (!force && body === this.lastSent && state.status !== 'playing') return;
		this.lastSent = body;
		this.lastSentAt = Date.now();
		void backendFetch(BASE + '/receiver/' + encodeURIComponent(this.deviceId) + '/state', {
			method: 'POST',
			body
		}).catch(() => undefined);
	}

	/** A code another account types to control this TV. Null when it cannot be minted. */
	async pairingCode(): Promise<{ code: string; expires: number } | null> {
		try {
			const response = await backendFetch(
				BASE + '/receiver/' + encodeURIComponent(this.deviceId) + '/pairing',
				{ method: 'POST', body: '{}' }
			);
			if (!response.ok) return null;
			return (await response.json()) as { code: string; expires: number };
		} catch {
			return null;
		}
	}

	async unlinkAll(): Promise<void> {
		try {
			await backendFetch(BASE + '/receiver/' + encodeURIComponent(this.deviceId) + '/links', {
				method: 'DELETE'
			});
		} catch {
			// The count on screen tells whether it worked.
		}
	}
}

import crypto from 'node:crypto';
import {
	cleanDeviceName,
	DEVICE_ID_PATTERN,
	idleState,
	type Command,
	type ReceiverEvent,
	type ReceiverInfo,
	type RemoteState,
	type SessionEvent
} from '../../remote/protocol';

// The server side of "phone as remote": receivers (TVs) register, controllers
// (phones) list them, link to another account's receiver with a code, and
// exchange commands and state. Everything lives in memory; a restart drops it
// and every client reconnects. No SvelteKit import here, so it runs under the
// plain node test runner.

export const LIMITS = {
	receiversPerUser: 10,
	controllersPerReceiver: 10,
	linksPerReceiver: 10,
	commandsPerSecondPerUser: 30,
	statesPerSecondPerReceiver: 10,
	pairFailures: 5,
	pairWindowMs: 10 * 60_000,
	codeTtlMs: 5 * 60_000,
	linkTtlMs: 24 * 60 * 60_000,
	offlineGraceMs: 2 * 60_000
} as const;

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;

export function normalizePairingCode(code: string): string {
	return code
		.toUpperCase()
		.replace(/[^0-9A-Z]/g, '')
		.replace(/[IL]/g, '1')
		.replace(/O/g, '0');
}

export function generatePairingCode(): string {
	const bytes = crypto.randomBytes(CODE_LENGTH);
	let code = '';
	for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
	return code;
}

function hashCode(code: string): string {
	return crypto.createHash('sha256').update(normalizePairingCode(code)).digest('hex');
}

interface Controller {
	id: number;
	userId: string;
	send: (event: SessionEvent) => void;
}

interface Receiver {
	id: string;
	userId: string;
	name: string;
	send: ((event: ReceiverEvent) => void) | null;
	/** Which registration owns `send`, so a stale stream's close cannot unregister a new one. */
	generation: number;
	offlineAt: number | null;
	state: RemoteState;
	stateSent: number;
	controllers: Map<number, Controller>;
	links: Map<string, number>;
	code: { hash: string; expires: number } | null;
}

/** Counts events in a fixed window. */
class Window {
	private count = 0;
	private started = 0;
	private readonly limit: number;
	private readonly windowMs: number;
	constructor(limit: number, windowMs: number) {
		this.limit = limit;
		this.windowMs = windowMs;
	}
	take(now: number): boolean {
		if (now - this.started >= this.windowMs) {
			this.started = now;
			this.count = 0;
		}
		if (this.count >= this.limit) return false;
		this.count += 1;
		return true;
	}
}

export type PairResult =
	| { ok: true; id: string; name: string }
	| { ok: false; reason: 'invalid' | 'limited' };

export type CommandResult = 'ok' | 'notfound' | 'limited';

export class RemoteRelay {
	private receivers = new Map<string, Receiver>();
	private commandWindows = new Map<string, Window>();
	private stateWindows = new Map<string, Window>();
	private failures = new Map<string, { count: number; since: number }>();
	private codes = new Map<string, string>();
	private nextId = 1;
	private generations = 1;

	private readonly now: () => number;
	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	// ---- receivers

	/**
	 * Registers a receiver stream. Returns null when `deviceId` belongs to
	 * another account, is malformed, or the user already has too many.
	 */
	registerReceiver(
		userId: string,
		deviceId: string,
		name: string,
		send: (event: ReceiverEvent) => void
	): { close: () => void } | null {
		if (!DEVICE_ID_PATTERN.test(deviceId)) return null;
		this.prune();

		let receiver = this.receivers.get(deviceId);
		if (receiver && receiver.userId !== userId) return null;
		if (!receiver) {
			const owned = [...this.receivers.values()].filter((r) => r.userId === userId).length;
			if (owned >= LIMITS.receiversPerUser) return null;
			receiver = {
				id: deviceId,
				userId,
				name: cleanDeviceName(name),
				send: null,
				generation: 0,
				offlineAt: null,
				state: { ...idleState },
				stateSent: this.now(),
				controllers: new Map(),
				links: new Map(),
				code: null
			};
			this.receivers.set(deviceId, receiver);
		}

		receiver.name = cleanDeviceName(name);
		const generation = this.generations++;
		receiver.generation = generation;
		receiver.send = send;
		receiver.offlineAt = null;
		for (const controller of receiver.controllers.values()) {
			controller.send({ event: 'state', state: receiver.state, sent: receiver.stateSent });
		}
		send({ event: 'hello', deviceId });
		send({ event: 'links', count: this.liveLinks(receiver).length });

		const target = receiver;
		return {
			close: () => {
				if (target.generation !== generation) return;
				target.send = null;
				target.offlineAt = this.now();
				for (const controller of target.controllers.values()) controller.send({ event: 'offline' });
			}
		};
	}

	private prune(): void {
		const now = this.now();
		for (const [id, receiver] of this.receivers) {
			if (receiver.offlineAt !== null && now - receiver.offlineAt > LIMITS.offlineGraceMs) {
				this.dropCode(receiver);
				this.receivers.delete(id);
			}
		}
	}

	private dropCode(receiver: Receiver): void {
		if (receiver.code) this.codes.delete(receiver.code.hash);
		receiver.code = null;
	}

	private liveLinks(receiver: Receiver): string[] {
		const now = this.now();
		const live: string[] = [];
		for (const [userId, expires] of receiver.links) {
			if (expires <= now) receiver.links.delete(userId);
			else live.push(userId);
		}
		return live;
	}

	private visible(userId: string, receiver: Receiver): boolean {
		if (receiver.userId === userId) return true;
		return this.liveLinks(receiver).includes(userId);
	}

	/** The receiver, when `userId` may see it. Unknown and foreign look the same. */
	private reachable(userId: string, id: string): Receiver | null {
		const receiver = this.receivers.get(id);
		if (!receiver || !this.visible(userId, receiver)) return null;
		return receiver;
	}

	listReceivers(userId: string): ReceiverInfo[] {
		this.prune();
		const list: ReceiverInfo[] = [];
		for (const receiver of this.receivers.values()) {
			if (receiver.offlineAt !== null || !this.visible(userId, receiver)) continue;
			const state = receiver.state;
			list.push({
				id: receiver.id,
				name: receiver.name,
				own: receiver.userId === userId,
				nowPlaying: state.videoId
					? { videoId: state.videoId, title: state.title, status: state.status }
					: null
			});
		}
		return list;
	}

	/** Only the receiver's own account publishes its state. */
	publishState(userId: string, id: string, state: RemoteState): 'ok' | 'notfound' | 'limited' {
		const receiver = this.receivers.get(id);
		if (!receiver || receiver.userId !== userId) return 'notfound';
		const now = this.now();
		let window = this.stateWindows.get(id);
		if (!window) this.stateWindows.set(id, (window = new Window(LIMITS.statesPerSecondPerReceiver, 1000)));
		if (!window.take(now)) return 'limited';
		receiver.state = state;
		receiver.stateSent = now;
		for (const controller of receiver.controllers.values()) {
			controller.send({ event: 'state', state, sent: now });
		}
		return 'ok';
	}

	// ---- controllers

	/** Opens a controller's view of one receiver. Null when it cannot see it. */
	attachController(
		userId: string,
		id: string,
		send: (event: SessionEvent) => void,
		name = ''
	): { close: () => void } | null {
		const receiver = this.reachable(userId, id);
		if (!receiver || receiver.controllers.size >= LIMITS.controllersPerReceiver) return null;
		const controller: Controller = { id: this.nextId++, userId, send };
		receiver.controllers.set(controller.id, controller);
		// The TV shows who connected; a controller that gave no name stays unannounced.
		if (name) receiver.send?.({ event: 'controller', name: cleanDeviceName(name) });
		if (receiver.offlineAt !== null) send({ event: 'offline' });
		else send({ event: 'state', state: receiver.state, sent: receiver.stateSent });
		return { close: () => void receiver.controllers.delete(controller.id) };
	}

	sendCommand(userId: string, id: string, command: Command, from: string): CommandResult {
		const receiver = this.reachable(userId, id);
		if (!receiver || !receiver.send) return 'notfound';
		const now = this.now();
		let window = this.commandWindows.get(userId);
		if (!window) this.commandWindows.set(userId, (window = new Window(LIMITS.commandsPerSecondPerUser, 1000)));
		if (!window.take(now)) return 'limited';
		receiver.send({ event: 'command', from: cleanDeviceName(from), command });
		return 'ok';
	}

	// ---- pairing

	/** A fresh code for the receiver's own account to show; the previous one stops working. */
	mintPairing(userId: string, id: string): { code: string; expires: number } | null {
		const receiver = this.receivers.get(id);
		if (!receiver || receiver.userId !== userId || receiver.offlineAt !== null) return null;
		this.dropCode(receiver);
		const code = generatePairingCode();
		const hash = hashCode(code);
		const expires = this.now() + LIMITS.codeTtlMs;
		receiver.code = { hash, expires };
		this.codes.set(hash, id);
		return { code, expires };
	}

	/**
	 * Links `userId` to the receiver that showed `code`. The code is consumed
	 * on success; every failure counts against the caller (`address` too).
	 */
	pair(userId: string, address: string, code: string): PairResult {
		const now = this.now();
		const keys = ['u:' + userId, 'a:' + address];
		for (const key of keys) {
			const failure = this.failures.get(key);
			if (failure && now - failure.since < LIMITS.pairWindowMs && failure.count >= LIMITS.pairFailures) {
				return { ok: false, reason: 'limited' };
			}
		}

		const fail = (): PairResult => {
			for (const key of keys) {
				const failure = this.failures.get(key);
				if (!failure || now - failure.since >= LIMITS.pairWindowMs) {
					this.failures.set(key, { count: 1, since: now });
				} else failure.count += 1;
			}
			return { ok: false, reason: 'invalid' };
		};

		const hash = hashCode(code);
		const id = this.codes.get(hash);
		const receiver = id ? this.receivers.get(id) : undefined;
		if (!receiver || !receiver.code || receiver.code.hash !== hash) return fail();
		if (receiver.code.expires <= now || receiver.offlineAt !== null) {
			this.dropCode(receiver);
			return fail();
		}
		if (receiver.userId !== userId) {
			this.liveLinks(receiver);
			if (!receiver.links.has(userId) && receiver.links.size >= LIMITS.linksPerReceiver) return fail();
			receiver.links.set(userId, now + LIMITS.linkTtlMs);
			receiver.send?.({ event: 'links', count: this.liveLinks(receiver).length });
		}
		this.dropCode(receiver);
		return { ok: true, id: receiver.id, name: receiver.name };
	}

	/** Unlinks every other account; their open sessions are told the receiver went. */
	revokeLinks(userId: string, id: string): boolean {
		const receiver = this.receivers.get(id);
		if (!receiver || receiver.userId !== userId) return false;
		receiver.links.clear();
		for (const [key, controller] of receiver.controllers) {
			if (controller.userId !== userId) {
				controller.send({ event: 'offline' });
				receiver.controllers.delete(key);
			}
		}
		receiver.send?.({ event: 'links', count: 0 });
		return true;
	}
}

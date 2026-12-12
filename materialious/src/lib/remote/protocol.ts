import z from 'zod';

// The messages a phone and a TV exchange through the server's relay. Shared by
// the server, the TV app and the web controller, so it must stay free of
// browser and SvelteKit imports and parse on Chromium 69 after lowering.

export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

const videoId = z.string().regex(VIDEO_ID_PATTERN);
const text = (max: number) => z.string().max(max);
const second = z.number().finite().min(0).max(24 * 3600);

export const queueItemSchema = z.object({
	videoId,
	title: text(200).optional(),
	author: text(120).optional(),
	lengthSeconds: second.optional()
});
export type QueueItem = z.infer<typeof queueItemSchema>;

export const MAX_QUEUE = 50;

export const commandSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('play') }),
	z.object({ type: z.literal('pause') }),
	z.object({ type: z.literal('seek'), to: second }),
	z.object({ type: z.literal('seekBy'), delta: z.number().finite().min(-600).max(600) }),
	z.object({ type: z.literal('volume'), level: z.number().finite().min(0).max(1) }),
	z.object({ type: z.literal('mute'), muted: z.boolean() }),
	z.object({ type: z.literal('captions'), track: text(64).nullable() }),
	z.object({ type: z.literal('speed'), rate: z.number().finite().min(0.25).max(2) }),
	z.object({
		type: z.literal('load'),
		videoId,
		playlistId: text(64).optional(),
		startTime: second.optional(),
		queue: z.array(queueItemSchema).max(MAX_QUEUE).optional()
	}),
	z.object({ type: z.literal('next') }),
	z.object({ type: z.literal('previous') }),
	z.object({ type: z.literal('stop') }),
	z.object({
		type: z.literal('queueAdd'),
		item: queueItemSchema,
		playNext: z.boolean().optional()
	}),
	z.object({ type: z.literal('queueRemove'), index: z.number().int().min(0).max(MAX_QUEUE) }),
	z.object({ type: z.literal('queuePlay'), index: z.number().int().min(0).max(MAX_QUEUE) })
]);
export type Command = z.infer<typeof commandSchema>;

export const playbackStatus = ['idle', 'loading', 'playing', 'paused', 'buffering', 'ended'] as const;

export const stateSchema = z.object({
	videoId: videoId.nullable(),
	title: text(200),
	author: text(120),
	status: z.enum(playbackStatus),
	position: second,
	duration: second,
	volume: z.number().finite().min(0).max(1),
	muted: z.boolean(),
	speed: z.number().finite().min(0.25).max(2),
	live: z.boolean(),
	captions: z.object({
		tracks: z.array(z.object({ id: text(64), label: text(80) })).max(60),
		active: text(64).nullable()
	}),
	queue: z.array(queueItemSchema).max(MAX_QUEUE),
	index: z.number().int().min(-1).max(MAX_QUEUE)
});
export type RemoteState = z.infer<typeof stateSchema>;

export const idleState: RemoteState = {
	videoId: null,
	title: '',
	author: '',
	status: 'idle',
	position: 0,
	duration: 0,
	volume: 1,
	muted: false,
	speed: 1,
	live: false,
	captions: { tracks: [], active: null },
	queue: [],
	index: -1
};

export const MAX_BODY_BYTES = 8 * 1024;

/** What a receiver is called on a phone. Control characters and long names are cut. */
export function cleanDeviceName(name: unknown): string {
	if (typeof name !== 'string') return 'TV';
	// eslint-disable-next-line no-control-regex
	const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
	return cleaned || 'TV';
}

export interface ReceiverInfo {
	id: string;
	name: string;
	/** True for this account's own TV; false for one linked with a code. */
	own: boolean;
	nowPlaying: { videoId: string; title: string; status: RemoteState['status'] } | null;
}

/** Events the receiver stream carries. */
export type ReceiverEvent =
	| { event: 'hello'; deviceId: string }
	| { event: 'command'; from: string; command: Command }
	| { event: 'links'; count: number }
	| { event: 'controller'; name: string };

/** Events a controller's session stream carries. */
export type SessionEvent =
	| { event: 'state'; state: RemoteState; sent: number }
	| { event: 'offline' };

// Seek bars and clocks interpolate between state messages.
export function interpolatedPosition(state: RemoteState, sentAt: number, now: number): number {
	if (state.status !== 'playing') return state.position;
	const elapsed = Math.max(0, (now - sentAt) / 1000) * state.speed;
	const end = state.duration > 0 ? state.duration : Number.POSITIVE_INFINITY;
	return Math.min(end, state.position + elapsed);
}

export function formatClock(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const two = (n: number) => (n < 10 ? '0' + n : String(n));
	return h > 0 ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
}

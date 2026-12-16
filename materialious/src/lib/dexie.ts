import type { Table } from 'dexie';
import Dexie from 'dexie';
import type { Video, VideoWatchHistory } from './api/model';

export interface FavouriteChannels {
	channelId: string;
	created: Date;
}

export interface ChannelSubscriptions {
	channelId: string;
	channelName: string;
	lastRSSFetch: Date;
	nextRSSFetch?: Date;
	rssFailureCount?: number;
}

export interface ChannelAvatars {
	channelId: string;
	avatarUrl: string;
	updated: Date;
}

/** The last feed page (Subscriptions, a channel's Videos) this account loaded, kept so the page still opens with no network. */
export interface FeedSnapshot {
	id: string;
	savedAt: number;
	videos: unknown[];
	/** What the page needs besides its items (a channel's header). */
	extra?: unknown;
}

const LEGACY_DB_NAME = 'materialious';

/**
 * The local database of a profile: subscriptions, the subscription feed, watch
 * history and channel avatars of the account using this device. Profile #1
 * keeps the name a single-account install has always used; each further
 * profile gets its own database, so nothing written by one account is read by
 * another.
 */
export function profileDbName(profileId: string): string {
	return profileId === '1' ? LEGACY_DB_NAME : `${LEGACY_DB_NAME}-${profileId}`;
}

export class MaterialiousDb extends Dexie {
	favouriteChannels!: Table<FavouriteChannels>;
	channelSubscriptions!: Table<ChannelSubscriptions>;
	subscriptionFeed!: Table<Video>;
	watchHistory!: Table<VideoWatchHistory>;
	channelAvatars!: Table<ChannelAvatars>;
	feedSnapshots!: Table<FeedSnapshot>;

	constructor(name = LEGACY_DB_NAME) {
		super(name);
		this.version(5).stores({
			favouriteChannels: 'channelId',
			channelSubscriptions: 'channelId',
			subscriptionFeed: 'videoId, authorId, published',
			watchHistory: 'videoId, authorId',
			channelAvatars: 'channelId'
		});
		this.version(6).stores({ feedSnapshots: 'id' });
	}
}

export const localDb = new MaterialiousDb();

/**
 * Deletes the local database of a profile being removed from the device. The
 * live `localDb` is never the database of a profile switched away from, so it
 * only has to be emptied when the profile being removed is profile #1.
 */
export async function eraseProfileDb(profileId: string): Promise<void> {
	if (profileId === '1') {
		await localDb.delete();
		return;
	}

	await Dexie.delete(profileDbName(profileId));
}

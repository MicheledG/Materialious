import type { ChannelSubscriptions } from '#lib/dexie';
import { decryptWithMasterKey, encryptWithMasterKey, getRawKey, getSecureHash } from './encryption';
import { backendFetch } from './request';

export async function getSubscriptionsBackend(): Promise<ChannelSubscriptions[]> {
	const resp = await backendFetch(`/api/user/subscriptions`, {
		method: 'GET'
	});

	// An empty list must mean that no channel is followed.
	if (!resp.ok) throw new Error(`Subscriptions not read: ${resp.status}`);

	const subscriptions: ChannelSubscriptions[] = [];

	const respJson = await resp.json();

	for (const sub of respJson.subscriptions) {
		subscriptions.push({
			channelName: (await decryptWithMasterKey(sub.channelNameNonce, sub.channelNameCipher)) ?? '',
			channelId: (await decryptWithMasterKey(sub.channelIdNonce, sub.channelIdCipher)) ?? '',
			lastRSSFetch: new Date(sub.lastRSSFetch)
		});
	}

	return subscriptions;
}

export async function updateRSSLastUpdated(authorId: string) {
	const rawKey = await getRawKey();
	if (!rawKey) return false;

	const internalAuthorId = await getSecureHash(authorId, rawKey);

	await backendFetch(`/api/user/subscriptions/${internalAuthorId}`, {
		method: 'PATCH'
	});
}

export async function amSubscribedBackend(authorId: string): Promise<boolean> {
	const rawKey = await getRawKey();
	if (!rawKey) return false;

	const internalAuthorId = await getSecureHash(authorId, rawKey);

	const resp = await backendFetch(`/api/user/subscriptions/${internalAuthorId}`, {
		method: 'GET'
	});
	if (!resp.ok) throw new Error(`Subscription not read: ${resp.status}`);

	const respJson = await resp.json();

	return respJson.amSubscribed;
}

export async function deleteUnsubscribeBackend(authorId: string) {
	const rawKey = await getRawKey();
	if (!rawKey) return false;

	const internalAuthorId = await getSecureHash(authorId, rawKey);

	const resp = await backendFetch(`/api/user/subscriptions/${internalAuthorId}`, {
		method: 'DELETE'
	});
	// A refusal must not look like a change that was saved.
	if (!resp.ok) throw new Error(`Subscription not removed: ${resp.status}`);
}

export async function postSubscribeBackend(
	authorId: string,
	authorName: string | undefined = undefined
) {
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const internalAuthorId = await getSecureHash(authorId, rawKey);

	if (!authorName) {
		const channel = await (await import('#lib/api/youtubejs/channel')).getChannelYTjs(authorId);
		authorName = channel.author;
	}

	const channelId = await encryptWithMasterKey(authorId);
	const channelName = await encryptWithMasterKey(authorName);

	const resp = await backendFetch(`/api/user/subscriptions/${internalAuthorId}`, {
		method: 'POST',
		body: JSON.stringify({
			channelIdCipher: channelId?.cipher,
			channelIdNonce: channelId?.nonce,
			channelNameCipher: channelName?.cipher,
			channelNameNonce: channelName?.nonce
		})
	});

	if (!resp.ok) throw new Error(`Subscription not saved: ${resp.status}`);
	const { parseChannelRSS, resumeChannelRSS } = await import('#lib/api/youtubejs/subscriptions');
	resumeChannelRSS(authorId);
	void parseChannelRSS(authorId);
}

// The subscription feed refreshes channel by channel in the background (YouTube.js reads each
// channel's feed, a few at a time) and reports each batch. After a resume the first read of the
// feed is the stored one; this waits for what the refresh brings.

/**
 * Calls `onUpdate` once when the subscription feed reports new videos within `withinMs`, then
 * stops. Returns the way to cancel it. Nothing is reported on a build whose feed comes from Invidious.
 */
export function afterFeedUpdate(onUpdate: () => void, withinMs = 3 * 60 * 1000): () => void {
	let stop: (() => void) | undefined;
	let done = false;
	const finish = () => {
		done = true;
		clearTimeout(timer);
		stop?.();
	};
	const timer = setTimeout(finish, withinMs);
	void import('#lib/api/youtubejs/subscriptions')
		.then((module) => {
			if (done) return;
			stop = module.onSubscriptionFeedUpdated(() => {
				finish();
				onUpdate();
			});
		})
		.catch(() => {});
	return finish;
}

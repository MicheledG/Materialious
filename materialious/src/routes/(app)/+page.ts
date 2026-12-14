import { resolve } from '$app/paths';
import { getPopular } from '#lib/api/index';
import { HTTPError } from '#lib/api/invidious/request';
import { isYTBackend } from '#lib/backend';
import { feedCacheStore, invidiousAuthStore, invidiousInstanceStore } from '#lib/store';
import { newInterfaceActive } from '#lib/newui/state';
import { tvUiActive } from '#lib/tv/active';
import { error, redirect } from '@sveltejs/kit';
import { get } from 'svelte/store';

export async function load() {
	// The TV interface redirects away from here; its launch must not ask for a list nobody shows.
	if (tvUiActive()) return { popularDisabled: true };

	// The new interface's Home is the ranked feed, not the subscriptions page.
	if (get(newInterfaceActive) && (isYTBackend() || get(invidiousAuthStore))) {
		return { popularDisabled: false, home: true };
	}

	if (isYTBackend()) {
		throw redirect(302, resolve('/(app)/subscriptions'));
	}

	if (!get(invidiousInstanceStore)) {
		return {
			popularDisabled: true
		};
	}

	let popular = get(feedCacheStore).popular;
	let popularDisabled: boolean = false;

	if (!popular) {
		let errorObj: HTTPError | undefined;
		try {
			popular = await getPopular();
		} catch (popularError) {
			if (popularError instanceof HTTPError) errorObj = popularError;
		}

		if (errorObj) {
			if (errorObj.response.status === 403) {
				popularDisabled = true;
			} else {
				throw error(500, errorObj.toString());
			}
		}

		feedCacheStore.set({ ...get(feedCacheStore), popular });
	} else {
		getPopular().then((newPopular) =>
			feedCacheStore.set({ ...get(feedCacheStore), popular: newPopular })
		);
	}

	return {
		popularDisabled: popularDisabled
	};
}

import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';
import { get } from 'svelte/store';
import { addToast } from '#lib/components/Toast.svelte';
import { _ } from '#lib/i18n/index';
import { playerState } from '#lib/store';
import { sleepTimerVibrateBeforeEnd } from '#lib/stores/player';
import { createSleepTimer, sleepReached } from './sleepTimer';

export const sleepTimer = createSleepTimer({
	onEnd: () => {
		// Whatever is playing by then, on the watch page or in the mini player.
		get(playerState)?.playerElement?.pause();
		// Any touch, click or key is the viewer being back.
		for (const type of ['pointerdown', 'keydown'])
			window.addEventListener(type, () => sleepReached.set(false), { capture: true, once: true });
		addToast({ data: { text: get(_)('player.pauseTimerFinished'), icon: 'snooze' } });
	},
	onWarning: () => {
		if (Capacitor.getPlatform() !== 'android' || !get(sleepTimerVibrateBeforeEnd)) return;
		void Haptics.vibrate().catch((error) => console.warn('Sleep timer vibration failed', error));
	}
});

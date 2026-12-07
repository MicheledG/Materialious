import { WebPlugin, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface PictureInPictureSourceRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

interface AndroidPictureInPicturePlugin {
	setPlaybackActive(options: { active: boolean }): Promise<void>;
	setAutoPipEnabled(options: { enabled: boolean }): Promise<void>;
	/**
	 * What the window shows while the app is in picture-in-picture: the video's
	 * place in the WebView (`null` for all of it) and the window's aspect ratio.
	 */
	setSourceRect(options: {
		rect: PictureInPictureSourceRect | null;
		aspectRatio: number;
	}): Promise<void>;
	addListener(
		eventName: 'pictureInPictureModeChanged',
		listenerFunc: (event: { isInPictureInPictureMode: boolean }) => void
	): Promise<PluginListenerHandle>;
}

class AndroidPictureInPictureWeb extends WebPlugin implements AndroidPictureInPicturePlugin {
	async setPlaybackActive(): Promise<void> {}
	async setAutoPipEnabled(): Promise<void> {}
	async setSourceRect(): Promise<void> {}
	async addListener(): Promise<PluginListenerHandle> {
		return { remove: async () => {} };
	}
}

export const AndroidPictureInPicture = registerPlugin<AndroidPictureInPicturePlugin>(
	'AndroidPictureInPicture',
	{ web: new AndroidPictureInPictureWeb() }
);

// Mounts the real ClosedCaptions component over a stand-in video whose clock the
// screenshot script sets, for newuiShots.mjs. Served by `vite dev`, never bundled.
import { mount } from 'svelte';
import ClosedCaptions from '#lib/components/player/ClosedCaptions.svelte';

let clock = 0;
let video: HTMLVideoElement | undefined;

export async function show(options: { time: number; controls?: boolean; fullscreen?: boolean }) {
	if (!video) {
		const stage = document.createElement('div');
		stage.id = 'caption-stage';
		stage.style.cssText =
			'position:fixed;inset:0;z-index:9999;background:linear-gradient(135deg,#2b4a66,#7a5a3c);display:flex;align-items:center;justify-content:center;';
		const shell = document.createElement('div');
		shell.id = 'caption-shell';
		shell.style.cssText = 'position:relative;width:100%;max-width:1280px;aspect-ratio:16/9;';
		video = document.createElement('video');
		video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
		Object.defineProperty(video, 'currentTime', {
			get: () => clock,
			set: (value: number) => {
				clock = value;
			}
		});
		shell.append(video);
		stage.append(shell);
		document.body.append(stage);
		if (options.controls) {
			const controls = document.createElement('div');
			controls.id = 'player-controls';
			controls.style.cssText =
				'position:absolute;left:0;right:0;bottom:0;height:72px;background:rgba(0,0,0,.6);';
			shell.append(controls);
		}
		mount(ClosedCaptions, {
			target: shell,
			props: {
				video: {
					videoId: 'harness',
					liveNow: false,
					fallbackPatch: 'youtubejs',
					captions: [
						{
							label: 'English (auto-generated)',
							language_code: 'en',
							url: 'https://www.youtube.com/api/timedtext?v=harness&kind=asr&lang=en&fmt=vtt'
						}
					]
				} as never,
				playerElement: video,
				showControls: !!options.controls
			}
		});
		// The rules pick the track; wait for it to load.
		await new Promise((resolve) => setTimeout(resolve, 1200));
	}
	clock = options.time;
	video.dispatchEvent(new Event('seeked'));
	await new Promise((resolve) => setTimeout(resolve, 300));
}

export async function fullscreen() {
	await document.getElementById('caption-shell')?.requestFullscreen();
}

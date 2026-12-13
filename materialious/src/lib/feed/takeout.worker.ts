import { seedFromFiles } from './takeoutFiles';

self.onmessage = async (event: MessageEvent<{ files: File[]; now: number }>) => {
	try {
		const seed = await seedFromFiles(event.data.files, event.data.now);
		(self as unknown as Worker).postMessage({ seed });
	} catch (error) {
		(self as unknown as Worker).postMessage({
			error: error instanceof Error ? error.message : String(error)
		});
	}
};

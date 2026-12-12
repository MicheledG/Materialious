<script lang="ts">
	import { onMount } from 'svelte';
	import { postDiag } from '#lib/diag/collect';

	let text = $state('measuring...');

	async function run(trigger: string) {
		const data = await postDiag(trigger);
		text = JSON.stringify(data, null, 2);
	}

	onMount(() => {
		void run('load');
		const again = () => setTimeout(() => void run('resize'), 400);
		window.addEventListener('resize', again);
		window.addEventListener('orientationchange', again);
		window.visualViewport?.addEventListener('resize', again);
		return () => {
			window.removeEventListener('resize', again);
			window.removeEventListener('orientationchange', again);
			window.visualViewport?.removeEventListener('resize', again);
		};
	});
</script>

<div class="diag-overlay">
	<button class="small" onclick={() => run('manual')}>Measure again</button>
	<pre>{text}</pre>
</div>

<style>
	.diag-overlay {
		position: fixed;
		inset: 4rem 0.5rem 0.5rem auto;
		max-width: 90vw;
		overflow: auto;
		padding: 0.5rem;
		background: rgb(0 0 0 / 0.85);
		color: #9f9;
		z-index: 99999;
		font-size: 11px;
	}

	pre {
		margin: 0;
		white-space: pre-wrap;
		word-break: break-all;
	}
</style>

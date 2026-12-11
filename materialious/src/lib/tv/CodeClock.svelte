<script lang="ts">
	// Counts down the five minutes a quick-connect code is good for; a new code starts it again.
	let { code }: { code: string } = $props();

	let left = $state(300);

	$effect(() => {
		void code;
		left = 300;
		const timer = setInterval(() => (left = Math.max(0, left - 1)), 1000);
		return () => clearInterval(timer);
	});

	const text = $derived(`${Math.floor(left / 60)}:${left % 60 < 10 ? '0' : ''}${left % 60}`);
</script>

<span>{text}</span>

<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import CodeCountdown from './CodeCountdown.svelte';
	import QrCode from './QrCode.svelte';
	import { linkUrlFor } from '#lib/qr/linkOrigin';
	import { formatCode, type LinkKind } from '#lib/qr/linkUrl';

	// A code to read out or type, the QR code that does the same by pointing a
	// camera at it, and how long both stay good. One component for every screen
	// that shows a code; `tv` swaps in the sizes and classes of the TV interface
	// (no flex `gap` or `aspect-ratio` here: Chromium 69).
	let {
		code,
		expires,
		kind,
		dashed = false,
		tv = false,
		qrSize = 200,
		codeSize = 28,
		ringSize = 36,
		testid = 'code-text'
	}: {
		code: string;
		expires: number;
		kind: LinkKind;
		dashed?: boolean;
		tv?: boolean;
		qrSize?: number;
		codeSize?: number;
		ringSize?: number;
		testid?: string;
	} = $props();

	const url = $derived(linkUrlFor(kind, code));
</script>

<div class="code-qr" class:tv>
	<div class="qr">
		<QrCode text={url} size={qrSize} label={$_('quickConnect.qrLabel')} />
	</div>
	<div class="side">
		<div
			class={tv ? 'tv-code' : 'code'}
			style:font-size="{codeSize}px"
			aria-live="polite"
			data-testid={testid}
		>
			{dashed ? formatCode(code) : code}
		</div>
		<div class="clock" style:font-size="{tv ? 36 : 14}px">
			<CodeCountdown {expires} size={ringSize} stroke={tv ? 6 : 4} fontSize={tv ? 36 : 14} />
		</div>
	</div>
</div>

<style>
	.code-qr {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		max-width: 100%;
	}

	.qr {
		margin: 0.5rem 1rem 0.5rem 0;
		max-width: 100%;
	}

	.side {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		margin: 0.5rem 0;
		min-width: 0;
	}

	.code {
		font-family: ui-monospace, 'Roboto Mono', 'DejaVu Sans Mono', monospace;
		font-weight: 600;
		letter-spacing: 0.12em;
		line-height: 1.1;
		word-break: keep-all;
		user-select: all;
	}

	.clock {
		margin-top: 0.75rem;
		opacity: 0.8;
	}

	.tv .qr {
		margin: 0 80px 0 0;
	}

	.tv .side {
		margin: 0;
	}

	.tv .clock {
		margin-top: 32px;
		opacity: 1;
	}

	.tv {
		flex-wrap: nowrap;
		justify-content: flex-start;
	}
</style>

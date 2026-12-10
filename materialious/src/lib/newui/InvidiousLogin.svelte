<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import type { InvidiousLoginError } from '@materialious/shared/invidious';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Alert from '#lib/newui/ui/alert/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';

	interface Props {
		method: 'token' | 'password';
		tokenSupported: boolean;
		passwordSupported: boolean;
		onmethod: (method: 'token' | 'password') => void;
		instance: string | undefined;
		username: string;
		password: string;
		loginError: InvidiousLoginError | null;
		pending: boolean;
		oncancel: () => void;
		ontoken: () => void;
		onsubmit: (event: SubmitEvent) => void;
	}

	let {
		method,
		tokenSupported,
		passwordSupported,
		onmethod,
		instance,
		username = $bindable(),
		password = $bindable(),
		loginError,
		pending,
		oncancel,
		ontoken,
		onsubmit
	}: Props = $props();
</script>

<div data-slot="invidious-login" class="mx-auto flex w-full max-w-md p-2 sm:p-4">
	<Card.Root class="w-full">
		<Card.Header>
			<Card.Title>{$_('newUi.signIn')}</Card.Title>
			{#if instance}
				<Card.Description class="break-all">{instance}</Card.Description>
			{/if}
		</Card.Header>
		<Card.Content>
			{#if pending}
				<div class="flex justify-center py-8"><Spinner class="size-6" /></div>
			{:else}
				<Tabs.Root
					value={method}
					onValueChange={(value) => onmethod(value as 'token' | 'password')}
				>
					{#if tokenSupported}
						<Tabs.List class="group-data-horizontal/tabs:h-auto w-full flex-wrap">
							<Tabs.Trigger value="token" class="h-auto min-w-fit py-1">
								{$_('invidiousAuth.tokenTab')}
							</Tabs.Trigger>
							<Tabs.Trigger value="password" class="h-auto min-w-fit py-1">
								{$_('loginWithPassword')}
							</Tabs.Trigger>
						</Tabs.List>
					{/if}

					<Tabs.Content value="token" class="pt-4">
						<Field.Field orientation="horizontal" class="flex-wrap justify-end">
							<Button type="button" variant="outline" onclick={oncancel}>{$_('cancel')}</Button>
							<Button type="button" disabled={!instance} onclick={ontoken}>{$_('login')}</Button>
						</Field.Field>
					</Tabs.Content>

					<Tabs.Content value="password" class="pt-4">
						{#if passwordSupported}
							<form {onsubmit}>
								<Field.Group>
									<Field.Field data-invalid={loginError === 'credentials'}>
										<Field.Label for="invidious-username">{$_('username')}</Field.Label>
										<Input
											id="invidious-username"
											name="username"
											autocomplete="username"
											bind:value={username}
											aria-invalid={loginError === 'credentials'}
											required
										/>
									</Field.Field>
									<Field.Field data-invalid={loginError === 'credentials'}>
										<Field.Label for="invidious-password">{$_('password')}</Field.Label>
										<Input
											id="invidious-password"
											name="password"
											type="password"
											autocomplete="current-password"
											bind:value={password}
											aria-invalid={loginError === 'credentials'}
											required
										/>
									</Field.Field>
									<Field.Description>{$_('invidiousAuth.registrationWarning')}</Field.Description>
									<Field.Field orientation="horizontal" class="flex-wrap justify-end">
										<Button type="button" variant="outline" onclick={oncancel}>
											{$_('cancel')}
										</Button>
										<Button type="submit" disabled={!instance}>{$_('login')}</Button>
									</Field.Field>
								</Field.Group>
							</form>
						{:else}
							<Field.Group>
								<Field.Description>{$_('invidiousAuth.passwordUnavailable')}</Field.Description>
								<Field.Field orientation="horizontal" class="justify-end">
									<Button type="button" variant="outline" onclick={oncancel}>
										{$_('cancel')}
									</Button>
								</Field.Field>
							</Field.Group>
						{/if}
					</Tabs.Content>
				</Tabs.Root>
			{/if}
		</Card.Content>
		{#if loginError}
			<Card.Footer>
				<Alert.Root variant="destructive" role="alert">
					<Alert.Description>{$_(`invidiousAuth.errors.${loginError}`)}</Alert.Description>
				</Alert.Root>
			</Card.Footer>
		{/if}
	</Card.Root>
</div>

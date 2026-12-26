<script lang="ts">
	import { onMount } from 'svelte';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { _ } from '#lib/i18n/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Alert from '#lib/newui/ui/alert/index.js';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import * as Table from '#lib/newui/ui/table/index.js';

	type User = {
		id: string;
		username: string;
		created: string;
	};

	let users = $state<User[]>([]);
	let loading = $state(true);
	let error = $state('');

	async function loadUsers() {
		loading = true;
		error = '';
		try {
			const resp = await fetch('/api/admin/users');
			if (!resp.ok) throw new Error(`Loading users answered ${resp.status}`);
			users = await resp.json();
		} catch (e) {
			console.error(e);
			error = $_('layout.loadUsersFailed');
		} finally {
			loading = false;
		}
	}

	let pendingDeleteUser = $state<User | null>(null);
	let deletingUserId = $state<string | null>(null);

	async function confirmDelete() {
		if (!pendingDeleteUser) return;

		deletingUserId = pendingDeleteUser.id;
		pendingDeleteUser = null;
		try {
			const resp = await fetch(`/api/admin/users/${deletingUserId}`, { method: 'DELETE' });
			if (!resp.ok) throw new Error(`Deleting a user answered ${resp.status}`);
			users = users.filter((u) => u.id !== deletingUserId);
			addToast({ data: { text: $_('layout.userDeleted') } });
		} catch (e) {
			console.error(e);
			error = $_('layout.deleteUserFailed');
		} finally {
			deletingUserId = null;
		}
	}

	onMount(() => {
		loadUsers();
	});
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	{#if loading}
		<div class="flex flex-col gap-2" role="status" aria-label={$_('layout.adminPanel')}>
			<Skeleton class="h-9 w-full" />
			<Skeleton class="h-9 w-full" />
			<Skeleton class="h-9 w-full" />
		</div>
	{:else if error}
		<Alert.Root variant="destructive">
			<Alert.Description>{error}</Alert.Description>
		</Alert.Root>
	{:else}
		<p class="text-muted-foreground text-sm">{$_('layout.totalUsers', { count: users.length })}</p>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{$_('username')}</Table.Head>
					<Table.Head>{$_('newUi.settingsPage.created')}</Table.Head>
					<Table.Head class="w-12"><span class="sr-only">{$_('delete')}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each users as user (user.id)}
					<Table.Row>
						<Table.Cell class="font-medium break-all whitespace-normal">{user.username}</Table.Cell>
						<Table.Cell class="text-muted-foreground">
							{new Date(user.created).toLocaleDateString()}
						</Table.Cell>
						<Table.Cell>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={`${$_('delete')} ${user.username}`}
								disabled={deletingUserId === user.id}
								onclick={() => (pendingDeleteUser = user)}
							>
								<Trash2 />
							</Button>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</div>

<AlertDialog.Root
	open={!!pendingDeleteUser}
	onOpenChange={(open) => {
		if (!open) pendingDeleteUser = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{$_('layout.confirmDeleteUser')}</AlertDialog.Title>
			<AlertDialog.Description>
				{$_('layout.confirmDeleteUserBody', { username: pendingDeleteUser?.username ?? '' })}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{$_('cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={confirmDelete}>
				{$_('delete')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

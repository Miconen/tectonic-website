<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/stores';
	import { formatPoints, formatRankText, getRankIconUrl } from '$lib/format/points';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Edit and delete state lives in the URL so the page works without JS.
	let editing = $derived($page.url.searchParams.get('edit'));
	let deleting = $derived($page.url.searchParams.get('delete'));
	let done = $derived($page.url.searchParams.get('done'));
	let doneRank = $derived($page.url.searchParams.get('rank') ?? '');

	let roleById = $derived(new Map((data.roles ?? []).map((r) => [r.id, r])));
	let pending = $state(false);

	const submit = () => {
		pending = true;
		return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			pending = false;
		};
	};

	const q = (key: string, value: string) => `?${key}=${encodeURIComponent(value)}`;

	function roleColor(color: number | undefined): string | undefined {
		return color ? `#${color.toString(16).padStart(6, '0')}` : undefined;
	}

	let createValues = $derived(
		form && 'action' in form && form.action === 'create' && 'values' in form
			? (form.values as Record<string, string>)
			: null
	);
</script>

<svelte:head>
	<title>Ranks — Admin — Tectonic</title>
</svelte:head>

<section class="stack-lg">
	<div>
		<a href="/admin" class="small muted">← Admin</a>
		<h1 class="display">Ranks</h1>
		<p class="muted">Rank tiers members reach by points. Changes apply right away.</p>
	</div>

	{#if form?.message}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{:else if done}
		<p class="notice notice-ok" role="status">
			Rank <strong>{formatRankText(doneRank)}</strong> {done}.
		</p>
	{/if}

	{#if data.roles === null}
		<p class="notice notice-warn">
			Couldn't load the Discord roles, so roles show as IDs and can't be changed right now.
		</p>
	{/if}

	{#snippet roleSelect(current: string | undefined, formId?: string)}
		<select name="role" form={formId} disabled={data.roles === null} aria-label="Discord role">
			<option value="" selected={!current}>None</option>
			{#if current && !roleById.has(current)}
				<option value={current} selected>Unknown role ({current})</option>
			{/if}
			{#each data.roles ?? [] as role (role.id)}
				<option value={role.id} selected={role.id === current}>@{role.name}</option>
			{/each}
		</select>
		{#if data.roles === null && current}
			<!-- Disabled selects aren't submitted; keep the current role. -->
			<input type="hidden" name="role" value={current} form={formId} />
		{/if}
	{/snippet}

	{#if editing}
		<!-- Inputs in the editing row belong to this form via their form attribute. -->
		<form
			id="edit-rank"
			method="POST"
			action="{q('edit', editing)}&/update"
			use:enhance={submit}
			hidden
		>
			<input type="hidden" name="name" value={editing} />
		</form>
	{/if}

	{#if data.ranks.length === 0}
		<div class="empty-state">No rank tiers yet. Add one below.</div>
	{:else}
		<div class="table-wrapper">
			<table class="table table-collapse-mobile admin-table">
				<thead>
					<tr>
						<th class="num">Order</th>
						<th>Icon</th>
						<th>Name</th>
						<th class="num">Min points</th>
						<th>Role</th>
						<th><span class="visually-hidden">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.ranks as rank (rank.name)}
						{@const iconUrl = getRankIconUrl(rank.icon)}
						{@const role = rank.role_id ? roleById.get(rank.role_id) : undefined}
						{#if editing === rank.name}
							<tr class="editing">
								<td data-label="Order" class="num">
									<input
										type="number"
										name="display_order"
										form="edit-rank"
										min="0"
										max="32767"
										required
										value={rank.display_order}
										aria-label="Display order"
									/>
								</td>
								<td data-label="Icon">
									<input
										type="text"
										name="icon"
										form="edit-rank"
										maxlength="200"
										value={rank.icon ?? ''}
										placeholder="<:jade:123…>"
										aria-label="Icon (Discord emoji)"
									/>
								</td>
								<td data-label="Name"><strong>{formatRankText(rank.name)}</strong></td>
								<td data-label="Min points" class="num">
									<input
										type="number"
										name="min_points"
										form="edit-rank"
										min="0"
										required
										value={rank.min_points}
										aria-label="Minimum points"
									/>
								</td>
								<td data-label="Role">{@render roleSelect(rank.role_id, 'edit-rank')}</td>
								<td class="actions">
									<button type="submit" form="edit-rank" disabled={pending}>Save</button>
									<a href="/admin/ranks" class="secondary" role="button">Cancel</a>
								</td>
							</tr>
						{:else}
							<tr>
								<td data-label="Order" class="num mono">{rank.display_order}</td>
								<td data-label="Icon">
									{#if iconUrl}
										<img src={iconUrl} alt="" class="rank-icon" title={rank.icon} />
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td data-label="Name">
									<strong>{formatRankText(rank.name)}</strong>
									<span class="muted mono tiny">{rank.name}</span>
								</td>
								<td data-label="Min points" class="num mono">{formatPoints(rank.min_points)}</td>
								<td data-label="Role">
									{#if !rank.role_id}
										<span class="muted">—</span>
									{:else if role}
										<span style:color={roleColor(role.color)}>@{role.name}</span>
									{:else}
										<span class="muted mono">{rank.role_id}</span>
									{/if}
								</td>
								<td class="actions">
									{#if deleting === rank.name}
										<form
											method="POST"
											action="{q('delete', rank.name)}&/delete"
											use:enhance={submit}
											class="inline-confirm"
										>
											<input type="hidden" name="name" value={rank.name} />
											<span class="small">Delete?</span>
											<button type="submit" class="danger" disabled={pending}>Delete</button>
											<a href="/admin/ranks" class="secondary" role="button">Cancel</a>
										</form>
									{:else}
										<a href={q('edit', rank.name)} class="secondary outline" role="button">Edit</a>
										<a href={q('delete', rank.name)} class="secondary outline" role="button">Delete</a>
									{/if}
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{/if}

	<form method="POST" action="?/create" use:enhance={submit} class="card stack-sm">
		<h2 class="section-heading">Add a rank</h2>
		<div class="grid-form">
			<label>
				Name
				<input
					type="text"
					name="name"
					maxlength="32"
					required
					placeholder="red_topaz"
					value={createValues?.name ?? ''}
				/>
			</label>
			<label>
				Min points
				<input type="number" name="min_points" min="0" required value={createValues?.min_points ?? ''} />
			</label>
			<label>
				Display order
				<input
					type="number"
					name="display_order"
					min="0"
					max="32767"
					required
					value={createValues?.display_order ?? data.ranks.length}
				/>
			</label>
			<label>
				Icon <span class="muted small">(optional)</span>
				<input
					type="text"
					name="icon"
					maxlength="200"
					placeholder="<:jade:123…>"
					value={createValues?.icon ?? ''}
				/>
			</label>
			<label>
				Role <span class="muted small">(optional)</span>
				{@render roleSelect(createValues?.role || undefined)}
			</label>
		</div>
		<div>
			<button type="submit" disabled={pending}>Add rank</button>
		</div>
	</form>
</section>

<style>
	.rank-icon {
		width: 24px;
		height: 24px;
		image-rendering: pixelated;
		display: block;
	}
	.admin-table input,
	.admin-table select,
	.admin-table button,
	.admin-table [role='button'] {
		margin: 0;
		padding: var(--space-1) var(--space-2);
		font-size: 0.875rem;
		height: auto;
	}
	.admin-table input[type='number'] {
		width: 7rem;
	}
	.admin-table input[type='text'] {
		width: 12rem;
	}
	.actions {
		white-space: nowrap;
		text-align: right;
	}
	.actions > * + *,
	.inline-confirm > * + * {
		margin-left: var(--space-1);
	}
	.inline-confirm {
		display: inline-flex;
		align-items: center;
		margin: 0;
	}
	.danger {
		background: var(--color-danger);
		border-color: var(--color-danger);
	}
	.grid-form {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: var(--space-3);
	}
	.grid-form label {
		margin: 0;
	}
</style>

<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { formatPoints, formatRankText, getRankIconUrl } from '#lib/format/points.ts';
	import { roleColor } from '#lib/format/role.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Selection and delete confirmation live in the URL so the page works without JS.
	let editing = $derived(page.url.searchParams.get('edit'));
	let confirmDelete = $derived(page.url.searchParams.get('delete') === '1');
	let done = $derived(page.url.searchParams.get('done'));
	let doneRank = $derived(page.url.searchParams.get('rank') ?? '');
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

	let createValues = $derived(
		form && 'action' in form && form.action === 'create' && 'values' in form
			? (form.values as Record<string, string>)
			: null
	);

	// ---------- the ladder ----------

	let byPoints = $derived([...data.ranks].sort((a, b) => a.min_points - b.min_points));
	let selected = $derived(data.ranks.find((r) => r.name === editing) ?? null);
	const STEP = 25;

	/** The selected rank's minimum as typed; the ladder and the preview follow it. */
	let draft = $derived(selected?.min_points ?? 0);

	const RUNG = 34;
	/** The least the ladder needs; it grows to match the editor beside it. */
	let minHeight = $derived(Math.max(440, byPoints.length * RUNG + 40));
	let boxHeight = $state(0);
	let height = $derived(Math.max(minHeight, boxHeight));

	/** Ranks with the draft applied, lowest first, each with its place on the ladder. */
	let rungs = $derived.by(() => {
		const list = byPoints
			.map((r) => ({ rank: r, min: r.name === editing ? draft : r.min_points }))
			.sort((a, b) => a.min - b.min);
		const top = Math.max(1, ...list.map((r) => r.min));
		const span = height - RUNG;
		// Square root spacing: low ranks are close together in points, high ones far apart.
		const ys = list.map((r) => span - Math.sqrt(Math.max(0, r.min) / top) * span);
		// Keep rungs from overlapping, then pull them back inside the box.
		for (let i = 1; i < ys.length; i++) ys[i] = Math.min(ys[i], ys[i - 1] - RUNG);
		const last = ys.length - 1;
		if (last >= 0 && ys[last] < 0) {
			ys[last] = 0;
			for (let i = last - 1; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] + RUNG);
		}
		const points = data.points ?? [];
		const counts = list.map((r, i) => {
			const next = list[i + 1]?.min ?? Infinity;
			return points.filter((p) => p >= r.min && p < next).length;
		});
		// 7px a member, as in the prototype, shrunk only when the biggest rank wouldn't fit.
		const perMember = Math.min(7, 240 / Math.max(1, ...counts));
		return list.map((r, i) => {
			const role = r.rank.role_id ? roleById.get(r.rank.role_id) : undefined;
			return {
				...r,
				y: ys[i],
				count: counts[i],
				bar: counts[i] * perMember,
				color: roleColor(role?.color) ?? 'var(--color-text-muted)',
				icon: getRankIconUrl(r.rank.icon)
			};
		});
	});

	let selectedRung = $derived(rungs.find((r) => r.rank.name === editing));

	/** What the typed minimum would do, from members' current points. */
	let impact = $derived.by(() => {
		if (!selected || data.points === null || draft === selected.min_points) return '';
		const i = byPoints.findIndex((r) => r.name === selected.name);
		const below = byPoints[i - 1];
		const above = byPoints[i + 1];
		const name = formatRankText(selected.name);
		if (below && draft <= below.min_points) {
			return `That's at or below ${formatRankText(below.name)} (${formatPoints(below.min_points)}).`;
		}
		if (above && draft >= above.min_points) {
			return `That's at or above ${formatRankText(above.name)} (${formatPoints(above.min_points)}).`;
		}
		const lo = Math.min(draft, selected.min_points);
		const hi = Math.max(draft, selected.min_points);
		const n = data.points.filter((p) => p >= lo && p < hi).length;
		if (n === 0) return 'No members would change rank.';
		const members = n === 1 ? '1 member' : `${n} members`;
		if (draft > selected.min_points) {
			return below
				? `${members} would drop to ${formatRankText(below.name)}.`
				: `${members} would lose their rank.`;
		}
		return `${members} would move up to ${name}.`;
	});
</script>

<svelte:head>
	<title>Ranks — Admin — Tectonic</title>
</svelte:head>

{#snippet roleSelect(current: string | undefined)}
	<select
		name="role"
		disabled={data.roles === null}
		style:color={roleColor(roleById.get(current ?? '')?.color)}
		onchange={(e) => (e.currentTarget.style.color = e.currentTarget.selectedOptions[0]?.style.color ?? '')}
	>
		<option value="" selected={!current} style:color="var(--color-text)">None</option>
		{#if current && !roleById.has(current)}
			<option value={current} selected>Unknown role ({current})</option>
		{/if}
		{#each data.roles ?? [] as role (role.id)}
			<option value={role.id} selected={role.id === current} style:color={roleColor(role.color)}>@{role.name}</option>
		{/each}
	</select>
	{#if data.roles === null && current}
		<!-- Disabled selects aren't submitted; keep the current role. -->
		<input type="hidden" name="role" value={current} />
	{/if}
{/snippet}

<section class="stack-lg">
	<div>
		<a href="/admin" class="small muted">← Admin</a>
		<h1 class="display">Ranks</h1>
	</div>

	{#if form?.message}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{:else if done}
		<p class="notice notice-ok" role="status">
			Rank <strong>{formatRankText(doneRank)}</strong> {done}. Changes apply right away.
		</p>
	{/if}

	{#if data.roles === null}
		<p class="notice notice-warn">
			Couldn't load the Discord roles, so roles show as IDs and can't be changed right now.
		</p>
	{/if}
	{#if data.points === null}
		<p class="notice notice-warn">
			Couldn't load members' points, so member counts and the change preview are missing.
		</p>
	{/if}

	<div class="layout">
		<div class="card ladder-box">
			{#if rungs.length === 0}
				<p class="muted">No ranks yet.</p>
			{:else}
				<ol class="ladder" style:min-height="{minHeight}px" bind:clientHeight={boxHeight} aria-label="Ranks by points needed">
					{#each rungs as r (r.rank.name)}
						<li class="rung-row" style:top="{r.y}px">
							<a
								href={q('edit', r.rank.name)}
								class={['rung', { current: r.rank.name === editing }]}
								aria-current={r.rank.name === editing ? 'true' : undefined}
							>
								<span class="rung-min">{formatPoints(r.min)}</span>
								<span class="tick" aria-hidden="true"></span>
								{#if r.icon}
									<img src={r.icon} alt="" class="rung-icon" />
								{:else}
									<span class="gem" style:background={r.color} aria-hidden="true"></span>
								{/if}
								<span class="rung-name">{formatRankText(r.rank.name)}</span>
								{#if data.points !== null}
									<span class="rung-count">
										<span class="bar" style:width="{r.bar}px" style:background={r.color}></span>
										<span class="count">{r.count}<span class="visually-hidden"> members</span></span>
									</span>
								{/if}
							</a>
						</li>
					{/each}
				</ol>
			{/if}
		</div>

		<aside class="editor" aria-label={selected ? `Move ${formatRankText(selected.name)}` : 'Ranks'}>
			{#if selected}
				<div class="editor-head">
					{#if selectedRung?.icon}
						<img src={selectedRung.icon} alt="" class="head-icon" />
					{:else}
						<span class="gem head-gem" style:background={selectedRung?.color} aria-hidden="true"></span>
					{/if}
					<h2 class="editor-title">{formatRankText(selected.name)}</h2>
				</div>
				<form
					method="POST"
					action="{q('edit', selected.name)}&/update"
					use:enhance={submit}
					class="card editor-form editor-main"
				>
					<input type="hidden" name="name" value={selected.name} />
					<label for="rank-min" class="reach-label">Members reach it at</label>
					<div class="stepper">
						<button type="button" class="step" aria-label="{STEP} fewer points" onclick={() => (draft = Math.max(0, (draft ?? 0) - STEP))}>−</button>
						<input
							id="rank-min"
							class="reach"
							type="number"
							name="min_points"
							min="0"
							required
							bind:value={draft}
							aria-describedby="rank-impact"
						/>
						<button type="button" class="step" aria-label="{STEP} more points" onclick={() => (draft = (draft ?? 0) + STEP)}>+</button>
					</div>
					<p id="rank-impact" class="impact" aria-live="polite">{impact}</p>
					<button type="submit" disabled={pending}>Save {formatRankText(selected.name)}</button>

					<details class="more">
						<summary>Display order, icon and role</summary>
						<div class="more-fields">
							<label>
								Display order
								<input type="number" name="display_order" min="0" max="32767" required value={selected.display_order} />
							</label>
							<label>
								Icon
								<input type="text" name="icon" maxlength="200" value={selected.icon ?? ''} placeholder="<:jade:123…>" />
							</label>
							<label>
								Role
								{@render roleSelect(selected.role_id)}
							</label>
						</div>
					</details>

					<div class="editor-foot">
						<a href="/admin/ranks" class="small muted">Done</a>
						{#if !confirmDelete}
							<a href="{q('edit', selected.name)}&delete=1" class="delete-link small">Delete this rank</a>
						{/if}
					</div>
				</form>

				{#if confirmDelete}
					<form
						method="POST"
						action="{q('edit', selected.name)}&delete=1&/delete"
						use:enhance={submit}
						class="card delete-confirm"
					>
						<input type="hidden" name="name" value={selected.name} />
						<span>Delete {formatRankText(selected.name)}?</span>
						<button type="submit" class="danger" disabled={pending}>Delete</button>
						<a href={q('edit', selected.name)} class="secondary outline" role="button">Keep it</a>
					</form>
				{/if}
			{:else}
				<div class="card editor-form">
					<p class="pick-hint">{rungs.length ? 'Pick a rank on the ladder to move it.' : 'Add the first rank.'}</p>
					<details class="more" open={!!createValues || rungs.length === 0}>
						<summary>Add a rank</summary>
						<form method="POST" action="?/create" use:enhance={submit} class="more-fields">
							<label>
								Name
								<input type="text" name="name" maxlength="32" required placeholder="red_topaz" value={createValues?.name ?? ''} />
							</label>
							<label>
								Min points
								<input type="number" name="min_points" min="0" required value={createValues?.min_points ?? ''} />
							</label>
							<label>
								Display order
								<input type="number" name="display_order" min="0" max="32767" required value={createValues?.display_order ?? data.ranks.length} />
							</label>
							<label>
								Icon <span class="muted small">(optional)</span>
								<input type="text" name="icon" maxlength="200" placeholder="<:jade:123…>" value={createValues?.icon ?? ''} />
							</label>
							<label>
								Role <span class="muted small">(optional)</span>
								{@render roleSelect(createValues?.role || undefined)}
							</label>
							<button type="submit" disabled={pending}>Add rank</button>
						</form>
					</details>
				</div>
			{/if}
		</aside>
	</div>
</section>

<style>
	.layout {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
		/* Side by side, both boxes are as tall as the taller one. */
		align-items: stretch;
	}
	.ladder-box {
		flex: 999 1 32rem;
		min-width: 0;
		display: flex;
		flex-direction: column;
		padding: var(--space-5) var(--space-5) var(--space-5) var(--space-2);
	}
	.editor {
		flex: 1 1 18rem;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	/* The main card fills the column, so it ends level with the ladder. */
	.editor > .editor-main {
		flex: 1;
	}
	/* Tall enough for square-root spacing to read, once there's room beside the editor. */
	@media (min-width: 960px) {
		.ladder-box {
			min-height: 44rem;
		}
	}
	.ladder {
		flex: 1;
		position: relative;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	/* The ladder's rail, behind the ticks. */
	.ladder::before {
		content: '';
		position: absolute;
		left: 5.25rem;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--color-border);
	}
	.rung-row {
		position: absolute;
		left: 0;
		right: 0;
		height: 34px;
		margin: 0;
		list-style: none;
	}
	.rung {
		display: flex;
		align-items: center;
		height: 100%;
		color: var(--color-text);
		border-radius: var(--radius);
	}
	.rung:hover .rung-name {
		text-decoration: underline;
	}
	.rung-min {
		width: 4.5rem;
		text-align: right;
		padding-right: var(--space-2);
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}
	.tick {
		width: 1.125rem;
		height: 2px;
		background: var(--color-border);
	}
	.gem {
		width: 14px;
		height: 14px;
		border-radius: 3px;
		transform: rotate(45deg);
		margin: 0 var(--space-3) 0 var(--space-1);
		flex: none;
	}
	.rung-icon {
		width: 22px;
		height: 22px;
		margin: 0 var(--space-2) 0 0;
		image-rendering: pixelated;
		flex: none;
	}
	.rung-name {
		width: 7.5rem;
		padding-right: var(--space-3);
		font-weight: 600;
		font-stretch: 110%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.rung-count {
		flex: 1;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}
	.bar {
		height: 10px;
		min-width: 2px;
		border-radius: 2px;
		opacity: 0.6;
	}
	.count {
		font-size: 0.8125rem;
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}
	.rung.current .rung-name {
		font-weight: 800;
	}
	.rung.current .tick {
		background: var(--color-accent);
	}
	.rung.current .gem,
	.rung.current .rung-icon {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}
	.editor-head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 2.5rem;
	}
	.head-gem {
		width: 22px;
		height: 22px;
		border-radius: 4px;
		margin: 0 var(--space-1);
	}
	.head-icon {
		width: 32px;
		height: 32px;
		image-rendering: pixelated;
	}
	.reach-label {
		font-weight: 600;
	}
	.stepper {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.step {
		flex: none;
		width: 44px;
		height: 44px;
		padding: 0;
		margin: 0;
		font-size: 1.25rem;
		line-height: 1;
		color: var(--color-text);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.step:hover {
		background: var(--color-border);
	}
	.editor .reach {
		flex: 1;
		min-width: 0;
		height: auto;
		padding: 0;
		text-align: center;
		font-size: 2.5rem;
		font-weight: 800;
		font-stretch: 112%;
		background: transparent;
		border: 0;
		box-shadow: none;
		-moz-appearance: textfield;
		appearance: textfield;
	}
	.reach::-webkit-inner-spin-button,
	.reach::-webkit-outer-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}
	.reach:focus-visible {
		outline: 2px solid var(--color-accent);
		border-radius: var(--radius);
	}
	.more summary {
		color: var(--color-text-muted);
		font-size: 0.875rem;
	}
	.more-fields label {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.more-fields {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		margin-top: var(--space-3);
	}
	.editor-foot {
		margin-top: auto;
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.pick-hint {
		margin: 0;
		color: var(--color-text-muted);
	}
	.editor-title {
		margin: 0;
		font-size: 2.125rem;
		font-weight: 900;
		font-stretch: 125%;
		letter-spacing: -0.02em;
		line-height: 1.1;
	}
	.editor-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	.editor label {
		margin: 0;
	}
	.editor input,
	.editor select {
		width: 100%;
		max-width: none;
		margin-bottom: 0;
	}
	.impact {
		margin: 0;
		min-height: 2.6em;
		font-size: 0.875rem;
		color: var(--color-text-muted);
	}
	.delete-link {
		color: var(--color-text-muted);
	}
	.delete-link:hover {
		color: var(--color-danger);
	}
	.delete-confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.delete-confirm > * {
		margin: 0;
	}
	.danger {
		background: var(--color-danger);
		border-color: var(--color-danger);
	}
	@media (max-width: 480px) {
		.rung-name {
			width: 6.5rem;
		}
		.rung-min {
			width: 3.5rem;
		}
		.ladder::before {
			left: 4.25rem;
		}
	}
</style>

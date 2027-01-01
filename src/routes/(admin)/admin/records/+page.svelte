<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { bossChoices, formatBossName, sizeWord, teamSize } from '#lib/format/boss.ts';
	import { formatDate, formatTicks, isTimeValue, parseTicks } from '#lib/format/time.ts';
	import type { RecordPreview } from '#lib/api/client.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const MAX_TEAM = 8;

	// Form state. A failed save keeps it: enhance updates `form` without
	// resetting the inputs.
	let bossName = $state('');
	let value = $state('');
	/** The members picked, in the order they were added. */
	let team = $state<string[]>([]);
	let search = $state('');
	let date = $state('');
	let awardPoints = $state(false);
	let pending = $state(false);

	let boss = $derived(data.bosses.find((b) => b.name === bossName));
	let isTime = $derived(boss ? isTimeValue(boss.value_type) : true);
	let valueLabel = $derived(isTime ? 'Time' : boss!.value_type[0].toUpperCase() + boss!.value_type.slice(1));

	let names = $derived(new Map(data.members.map((m) => [m.id, m.label])));
	const nameOf = (id: string) => names.get(id) ?? id;

	/** One line per boss, with raids that differ only by team size as one line. */
	let choices = $derived(bossChoices(data.bosses));
	let choice = $derived(choices.find((c) => c.sizes.some((b) => b.name === bossName)));
	let sizeIndex = $derived(choice ? choice.sizes.findIndex((b) => b.name === bossName) : -1);

	/** ToA-style raids: the level picked, and solo or team by how many members are picked. */
	let levels = $derived(choice?.levels ?? null);
	let levelIndex = $derived(levels ? levels.findIndex((l) => l.solo?.name === bossName || l.team?.name === bossName) : -1);

	/** Solo bosses and bosses named for their size (tob_3) take exactly that many members. */
	let fixedSize = $derived(levels ? null : boss ? teamSize(boss) : null);

	/** Switches to a boss, keeping the members already picked in their slots. */
	function setBoss(name: string) {
		bossName = name;
		const b = data.bosses.find((x) => x.name === name);
		const size = b ? teamSize(b) : null;
		if (size) team = team.slice(0, size);
	}

	/** The solo board for one member, the team board for more; the other if a level has only one. */
	function levelBoard(l: { solo?: { name: string }; team?: { name: string } }, members: number) {
		return (members > 1 ? (l.team ?? l.solo) : (l.solo ?? l.team))!.name;
	}

	function setLevel(i: number) {
		if (levels?.[i]) bossName = levelBoard(levels[i], picked.length);
	}

	// Adding or removing a member moves a ToA record between its solo and team board.
	$effect(() => {
		if (!levels || levelIndex < 0) return;
		const want = levelBoard(levels[levelIndex], picked.length);
		if (want !== bossName) bossName = want;
	});

	/** A raid starts on the size or level with the most records, the smallest when it has none. */
	function pickChoice(key: string) {
		const c = choices.find((x) => x.key === key);
		if (!c) return;
		if (c.levels) {
			const count = (l: (typeof c.levels)[number]) => (l.solo?.records ?? 0) + (l.team?.records ?? 0);
			const start = c.levels.reduce((best, l) => (count(l) > count(best) ? l : best), c.levels[0]);
			bossName = levelBoard(start, team.filter(Boolean).length);
			return;
		}
		const start = c.sizes.reduce((best, b) => (b.records > best.records ? b : best), c.sizes[0]);
		setBoss(start.name);
	}

	/** The raids, each its own category in the data, share one "Raids" heading. */
	const RAID = /^(Chambers of Xeric|Theatre of Blood|Tombs of Amascut|The Fractured Archive)\b/;

	/**
	 * Choices under headings, in category order: all raids under "Raids", and a
	 * category with a single line on its own (no heading repeating its name).
	 */
	let groups = $derived.by(() => {
		const out: { heading: string | null; choices: typeof choices }[] = [];
		const byCategory = new Map<string, typeof choices>();
		for (const c of choices) byCategory.set(c.category, [...(byCategory.get(c.category) ?? []), c]);
		let raids: (typeof out)[number] | null = null;
		for (const [category, list] of byCategory) {
			if (RAID.test(category)) {
				if (!raids) out.push((raids = { heading: 'Raids', choices: [] }));
				// Inside "Raids", a lone line reads as its raid; ToA's many lines keep their raid's name.
				raids.choices.push(...list);
			} else {
				out.push({ heading: list.length > 1 ? category : null, choices: list });
			}
		}
		return out;
	});

	// The value as the API will get it, or why it can't be read yet.
	let parsed = $derived.by((): { ticks: number } | { error: string } | null => {
		const v = value.trim();
		if (!v) return null;
		if (isTime) return parseTicks(v);
		return /^\d+$/.test(v) && Number(v) > 0 ? { ticks: Number(v) } : { error: `Enter a positive whole number.` };
	});

	let picked = $derived(team);
	/** How many members this board takes at most. */
	let capacity = $derived(fixedSize ?? MAX_TEAM);
	let byId = $derived(new Map(data.members.map((m) => [m.id, m])));
	let matches = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!q) return [];
		return data.members
			.filter((m) => !team.includes(m.id) && (m.label.toLowerCase().includes(q) || (m.rsn ?? '').toLowerCase().includes(q)))
			.slice(0, 6);
	});
	function addMember(id: string) {
		if (team.length < capacity && !team.includes(id)) team = [...team, id];
		search = '';
	}
	let teamComplete = $derived(fixedSize ? picked.length === fixedSize : picked.length > 0);
	let ready = $derived(!!boss && teamComplete && parsed != null && 'ticks' in parsed);

	const fmt = (v: number) => (isTime ? formatTicks(v) : String(v));

	// ---------- live placement check ----------

	type Check =
		| { state: 'idle' }
		| { state: 'loading' }
		| { state: 'message'; message: string }
		| { state: 'ok'; preview: RecordPreview };
	let check = $state<Check>({ state: 'idle' });

	$effect(() => {
		if (!ready) {
			check = { state: 'idle' };
			return;
		}
		const q = new URLSearchParams({ boss: bossName, value: value.trim() });
		for (const id of picked) q.append('user_id', id);

		const ctl = new AbortController();
		const timer = setTimeout(async () => {
			check = { state: 'loading' };
			try {
				const res = await fetch(`/admin/records/preview?${q}`, { signal: ctl.signal });
				const body = await res.json();
				check = body.preview
					? { state: 'ok', preview: body.preview }
					: { state: 'message', message: body.message ?? `Check failed (${res.status}).` };
			} catch (e) {
				if (!ctl.signal.aborted) check = { state: 'message', message: 'Check failed. Try again.' };
			}
		}, 300);
		return () => {
			clearTimeout(timer);
			ctl.abort();
		};
	});

	type Ranked = NonNullable<RecordPreview['ranking']>[number];
	type Row = Ranked | 'gap';

	let preview = $derived(check.state === 'ok' ? check.preview : null);

	/** The board, then a gap, then the rows around the new one if it's below. */
	let rows = $derived.by((): Row[] => {
		if (check.state !== 'ok') return [];
		const { position_count: board, position } = check.preview;
		const ranking = check.preview.ranking ?? [];
		const keep = new Set<number>();
		for (let i = 0; i < Math.min(board, ranking.length); i++) keep.add(i);
		const at = position ? position - 1 : -1;
		for (let i = at - 2; i <= at + 2; i++) if (i >= 0 && i < ranking.length) keep.add(i);
		const out: Row[] = [];
		let last = -1;
		for (const i of [...keep].sort((a, b) => a - b)) {
			if (last >= 0 && i > last + 1) out.push('gap');
			out.push(ranking[i]);
			last = i;
		}
		return out;
	});

	// ---------- after saving ----------

	let saved = $derived.by(() => {
		const p = page.url.searchParams;
		const name = p.get('saved');
		if (!name) return null;
		const b = data.bosses.find((x) => x.name === name);
		const v = Number(p.get('value'));
		return {
			boss: b ? formatBossName(b.display_name, b.category) : name,
			value: b && !isTimeValue(b.value_type) ? String(v) : formatTicks(v),
			position: p.get('position') ? Number(p.get('position')) : null,
			points: p.get('points') ? Number(p.get('points')) : null
		};
	});

	const ordinal = (n: number) => `#${n}`;
</script>

<svelte:head>
	<title>PB records — Admin — Tectonic</title>
</svelte:head>

<section class="stack-lg">
	<div>
		<a href="/admin" class="small muted">← Admin</a>
		<h1 class="display">PB records</h1>
	</div>

	{#if form?.message}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{:else if saved}
		<p class="notice notice-ok" role="status">
			Saved {saved.value} on {saved.boss}:
			{#if saved.position}
				{ordinal(saved.position)}.
			{:else}
				not ranked (the member already has a better PB).
			{/if}
			{#if saved.points}
				Each member got +{saved.points} points.
			{/if}
		</p>
	{/if}

	<div class="layout">
		<form
			method="POST"
			action="?/create"
			class="card stack"
			use:enhance={({ formData }) => {
				pending = true;
				// datetime-local has no time zone: send the moment it means here.
				if (date) formData.set('date', new Date(date).toISOString());
				return async ({ update }) => {
					await update();
					pending = false;
				};
			}}
		>
			<div class="boss-row">
			<label class="boss-field">
				Boss
				<select value={choice?.key ?? ''} onchange={(e) => pickChoice(e.currentTarget.value)} required>
					<option value="" disabled>Pick a boss</option>
					{#each groups as g, gi (gi)}
						{#if g.heading}
							<optgroup label={g.heading}>
								{#each g.choices as c (c.key)}
									<option value={c.key}>{g.heading === c.category ? c.short : c.label}</option>
								{/each}
							</optgroup>
						{:else}
							{#each g.choices as c (c.key)}
								<option value={c.key}>{c.label}</option>
							{/each}
						{/if}
					{/each}
				</select>
			</label>
			<input type="hidden" name="boss" value={bossName} />

			{#if levels && levels.length > 0 && levelIndex >= 0}
				<div class="size-picker" aria-labelledby="level-label">
					<span class="size-label small muted" id="level-label">Raid level</span>
					<div class="stepper">
						<button
							type="button"
							class="step"
							aria-label="Lower level"
							disabled={levelIndex <= 0}
							onclick={() => setLevel(levelIndex - 1)}>‹</button
						>
						<output class="size-value" aria-live="polite">{levels[levelIndex].level}+</output>
						<button
							type="button"
							class="step"
							aria-label="Higher level"
							disabled={levelIndex >= levels.length - 1}
							onclick={() => setLevel(levelIndex + 1)}>›</button
						>
					</div>
				</div>
			{:else if choice && choice.sizes.length > 1}
				<div class="size-picker" aria-labelledby="size-label">
					<span class="size-label small muted" id="size-label">Team size</span>
					<div class="stepper">
						<button
							type="button"
							class="step"
							aria-label="Smaller team"
							disabled={sizeIndex <= 0}
							onclick={() => setBoss(choice.sizes[sizeIndex - 1].name)}>‹</button
						>
						<output class="size-value" aria-live="polite">{sizeWord(teamSize(choice.sizes[sizeIndex]) ?? 0)}</output>
						<button
							type="button"
							class="step"
							aria-label="Bigger team"
							disabled={sizeIndex >= choice.sizes.length - 1}
							onclick={() => setBoss(choice.sizes[sizeIndex + 1].name)}>›</button
						>
					</div>
				</div>
			{/if}
			</div>

			<fieldset class="team">
				<legend>
					{boss?.solo && !levels ? 'Member' : 'Team'}
					{#if levels && boss}
						<span class="muted small">({boss.solo ? 'solo board' : 'team board'})</span>
					{:else if fixedSize && fixedSize > 1}
						<span class="muted small">({picked.length} of {fixedSize})</span>
					{/if}
				</legend>
				{#each team as id (id)}<input type="hidden" name="user_id" value={id} />{/each}
				{#if team.length}
					<ul class="chips">
						{#each team as id, i (id)}
							<li class="chip-member">
								<span>{byId.get(id)?.label ?? id}</span>
								<button type="button" class="chip-x" aria-label="Remove {byId.get(id)?.label ?? id}" onclick={() => (team = team.filter((_, j) => j !== i))}>✕</button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if team.length < capacity}
					<div class="picker">
						<input
							type="search"
							bind:value={search}
							placeholder={team.length ? 'Add another member' : 'Search members'}
							aria-label="Find a member"
							autocomplete="off"
							onkeydown={(e) => {
								// Enter adds the top match instead of submitting the form.
								if (e.key === 'Enter') {
									e.preventDefault();
									if (matches[0]) addMember(matches[0].id);
								}
							}}
						/>
						{#if matches.length}
							<ul class="matches">
								{#each matches as m (m.id)}
									<li>
										<button type="button" class="match" onclick={() => addMember(m.id)}>
											<span class="match-name">{m.label}</span>
											{#if m.rsn && m.rsn !== m.label}<span class="muted small">{m.rsn}</span>{/if}
										</button>
									</li>
								{/each}
							</ul>
						{:else if search.trim()}
							<small class="muted">No member matches "{search.trim()}".</small>
						{/if}
					</div>
				{/if}
			</fieldset>

			<div class="pair">
			<label>
				{valueLabel}
				<input
					name="value"
					bind:value
					placeholder={isTime ? '1:23.4' : '100'}
					autocomplete="off"
					inputmode={isTime ? 'text' : 'numeric'}
					aria-invalid={parsed && 'error' in parsed ? true : undefined}
					required
				/>
				{#if parsed && 'error' in parsed}
					<small class="error">{parsed.error}</small>
				{:else if parsed && isTime}
					<small class="muted">{formatTicks(parsed.ticks)} · {parsed.ticks} ticks</small>
				{/if}
			</label>

			<label>
				Date <span class="muted small">(empty is now)</span>
				<input type="datetime-local" name="date" bind:value={date} max={new Date().toISOString().slice(0, 16)} />
			</label>
			</div>

			<label class="checkbox">
				<input type="checkbox" name="award_points" bind:checked={awardPoints} />
				<span>
					Give PB points
					{#if check.state === 'ok' && check.preview.position === 1 && check.preview.points_per_member}
						<span class="muted small">(+{check.preview.points_per_member} to each member, since it takes #1)</span>
					{:else}
						<span class="muted small">(only if it takes #1)</span>
					{/if}
				</span>
			</label>

			<div>
				<button type="submit" disabled={pending || !ready}>Save PB</button>
			</div>
		</form>

		<aside class="card stack-sm" aria-live="polite">
			<h2 class="section-heading">Where it lands</h2>

			{#if check.state === 'idle'}
				<p class="muted">Pick a boss, the {boss?.solo ? 'member' : 'team'} and a {valueLabel.toLowerCase()} to see where it would rank.</p>
			{:else if check.state === 'loading'}
				<p class="muted">Checking…</p>
			{:else if check.state === 'message'}
				<p class="notice notice-error">{check.message}</p>
			{:else if preview}
				{@render result(preview)}
			{/if}
		</aside>
	</div>
</section>

{#snippet result(p: RecordPreview)}
				{#if p.position == null}
					<p class="notice notice-warn">
						<strong>Won't rank.</strong>
						{#if p.current_best}
							{nameOf(p.current_best.user_ids?.[0] ?? '')} already has {fmt(p.current_best.value)}
							({ordinal(p.current_best.position)}), which is as good or better. Saving keeps it in their history only.
						{:else}
							A better or equal record already counts for this member.
						{/if}
					</p>
				{:else}
					<p class="verdict">
						<span class="rank rank-{Math.min(p.position, 4)}">{ordinal(p.position)}</span>
						of {p.ranking?.length ?? 0}
						{#if p.on_board}
							<span class="badge">on the board</span>
						{:else}
							<span class="muted small">· below the board (top {p.position_count})</span>
						{/if}
					</p>
					{#if p.displaced}
						<p class="small">
							Moves {fmt(p.displaced.value)} by {(p.displaced.user_ids ?? []).map(nameOf).join(', ')} down to {ordinal(p.position + 1)}.
						</p>
					{/if}
					{#if p.current_best}
						<p class="small muted">
							Improves on their {fmt(p.current_best.value)} ({ordinal(p.current_best.position)}).
						</p>
					{/if}
					{#if p.position === 1 && p.points_per_member}
						<p class="small">
							Takes #1: {awardPoints ? 'gives' : 'would give, with “Give PB points” ticked,'} +{p.points_per_member} points to each member.
						</p>
					{/if}
				{/if}

				<div class="table-wrapper">
					<table class="table preview">
						<tbody>
							{#each rows as r, i (r === 'gap' ? `gap-${i}` : (r.record_id ?? 'new'))}
								{#if r === 'gap'}
									<tr class="gap"><td colspan="4" class="muted text-center">…</td></tr>
								{:else}
									<tr class={{ new: r.new, 'off-board': r.position > p.position_count }}>
										<td class="num mono">{ordinal(r.position)}</td>
										<td class="mono">{fmt(r.value)}</td>
										<td class="truncate">{(r.user_ids ?? []).map(nameOf).join(', ')}</td>
										<td class="muted small nowrap">{r.new ? 'new' : formatDate(r.date)}</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
{/snippet}

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(18rem, 1fr) minmax(20rem, 1.2fr);
		gap: var(--space-4);
		align-items: start;
	}
	@media (max-width: 52rem) {
		.layout {
			grid-template-columns: 1fr;
		}
	}
	form label,
	fieldset {
		margin: 0;
	}
	.checkbox {
		display: flex;
		gap: var(--space-2);
		align-items: baseline;
	}
	.error {
		color: var(--color-danger);
		white-space: pre-line;
	}
	.warn {
		color: var(--color-warning);
	}
	.verdict {
		font-size: 1.25rem;
		display: flex;
		gap: var(--space-2);
		align-items: center;
		margin: 0;
	}
	.preview td {
		padding-block: var(--space-1);
	}
	.preview tr.new td {
		background: color-mix(in srgb, var(--color-accent) 18%, transparent);
		font-weight: 600;
	}
	.preview tr.off-board td {
		opacity: 0.7;
	}
	.num {
		width: 3rem;
	}
	.size-picker {
		margin: calc(-1 * var(--space-2)) 0 var(--space-4);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.stepper {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.step {
		width: 44px;
		height: 44px;
		padding: 0;
		margin: 0;
		font-size: 1.4rem;
		line-height: 1;
		color: var(--color-text);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.step:hover:not(:disabled) {
		background: var(--color-border);
	}
	.step:disabled {
		opacity: 0.35;
	}
	.size-value {
		min-width: 5.5rem;
		text-align: center;
		font-size: 1.25rem;
		font-weight: 800;
		font-stretch: 112%;
	}
	.boss-row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-3) var(--space-4);
	}
	.boss-field {
		flex: 1 1 12rem;
		width: auto;
		min-width: 0;
		margin: 0;
	}
	.boss-row .step {
		width: 36px;
		height: 36px;
	}
	.boss-row .size-value {
		min-width: 4.75rem;
		font-size: 1.125rem;
	}
	/* Lines the stepper's buttons up with the select beside it. */
	.boss-row .stepper {
		min-height: 3.5rem;
	}
	.boss-field select {
		margin-bottom: 0;
	}
	.boss-row .size-picker {
		margin: 0;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-4);
	}
	.pair label {
		margin: 0;
	}
	@media (max-width: 480px) {
		.pair {
			grid-template-columns: 1fr;
		}
	}
	.team {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin: 0;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chip-member {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		margin: 0;
		padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
		list-style: none;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		border-radius: 999px;
		font-weight: 600;
	}
	.chip-x {
		width: 1.75rem;
		height: 1.75rem;
		padding: 0;
		margin: 0;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-muted);
		line-height: 1;
	}
	.chip-x:hover {
		background: var(--color-border);
		color: var(--color-text);
	}
	.picker input {
		max-width: none;
		margin-bottom: 0;
	}
	.matches {
		margin: var(--space-2) 0 0;
		padding: 0;
		list-style: none;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
		overflow: hidden;
	}
	.matches li {
		list-style: none;
		margin: 0;
	}
	.matches li + li {
		border-top: 1px solid var(--color-border);
	}
	.match {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		width: 100%;
		margin: 0;
		padding: var(--space-2) var(--space-3);
		text-align: left;
		color: var(--color-text);
		background: transparent;
		border: 0;
		border-radius: 0;
	}
	.match:hover,
	.match:focus-visible {
		background: var(--color-surface-2);
	}
	.match-name {
		font-weight: 600;
	}
</style>

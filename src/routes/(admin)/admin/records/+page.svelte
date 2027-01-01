<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { bossChoices, formatBossName, sizeWord, teamSize } from '#lib/format/boss.ts';
	import { formatDate, formatTicks, isTimeValue, parseTicks } from '#lib/format/time.ts';
	import type { RankedRecord, RecordPreview } from '#lib/api/client.ts';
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
	/** The record being edited, or null when adding a new PB. */
	let editing = $state<{ id: number } | null>(null);
	/** The record whose removal is waiting for its second confirmation. */
	let confirmRemove = $state<RankedRecord | null>(null);
	/** Bumped after a save, so the board reloads. */
	let boardVersion = $state(0);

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
	/** Whether the member list under "who ran it?" is open. */
	let adderOpen = $state(false);
	let matches = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!adderOpen && !q) return [];
		return data.members
			.filter((m) => !team.includes(m.id) && (!q || m.label.toLowerCase().includes(q) || (m.rsn ?? '').toLowerCase().includes(q)))
			.slice(0, 8);
	});
	function addMember(id: string) {
		if (team.length < capacity && !team.includes(id)) team = [...team, id];
		search = '';
	}
	let teamComplete = $derived(fixedSize ? picked.length === fixedSize : picked.length > 0);
	let ready = $derived(!!boss && teamComplete && parsed != null && 'ticks' in parsed);

	const fmt = (v: number) => (isTime ? formatTicks(v) : String(v));

	/** The typed time in milliseconds, before rounding to ticks, to tell when rounding changed it. */
	function rawMs(text: string) {
		const parts = text.trim().split(':').map((x) => Number(x));
		let ms = 0;
		for (const part of parts) ms = ms * 60 + part;
		return Math.round(ms * 1000);
	}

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
		if (editing) q.set('record_id', String(editing.id));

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

	// ---------- the picked boss's board ----------

	type Board =
		| { state: 'idle' }
		| { state: 'loading' }
		| { state: 'message'; message: string }
		| { state: 'ok'; boss: string; positionCount: number; ranking: RankedRecord[] };
	let board = $state<Board>({ state: 'idle' });

	$effect(() => {
		const name = bossName;
		void boardVersion;
		if (!name) {
			board = { state: 'idle' };
			return;
		}
		const ctl = new AbortController();
		const current = untrack(() => board);
		if (current.state !== 'ok' || current.boss !== name) board = { state: 'loading' };
		(async () => {
			try {
				const res = await fetch(`/admin/records/ranking?${new URLSearchParams({ boss: name })}`, { signal: ctl.signal });
				const body = await res.json();
				board = body.ranking
					? { state: 'ok', boss: name, positionCount: body.positionCount, ranking: body.ranking }
					: { state: 'message', message: body.message ?? `Couldn't load the board (${res.status}).` };
			} catch {
				if (!ctl.signal.aborted) board = { state: 'message', message: "Couldn't load the board. Try again." };
			}
		})();
		return () => ctl.abort();
	});

	/** A datetime-local value for an ISO time, in this browser's time zone. */
	function localInput(iso: string) {
		const d = new Date(iso);
		return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
	}

	/** Loads a record into the sentence, to change and save. */
	function startEdit(r: RankedRecord) {
		if (r.record_id == null) return;
		editing = { id: r.record_id };
		confirmRemove = null;
		value = fmt(r.value);
		team = [...(r.user_ids ?? [])];
		date = r.date ? localInput(r.date) : '';
		awardPoints = false;
		document.querySelector('.sentence')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	function clearSentence() {
		editing = null;
		confirmRemove = null;
		value = '';
		team = [];
		date = '';
		awardPoints = false;
	}

	// ---------- after saving ----------

	let saved = $derived.by(() => {
		const p = page.url.searchParams;
		const name = p.get('saved') ?? p.get('updated') ?? p.get('removed');
		if (!name) return null;
		const b = data.bosses.find((x) => x.name === name);
		const v = Number(p.get('value'));
		return {
			boss: b ? formatBossName(b.display_name, b.category) : name,
			value: b && !isTimeValue(b.value_type) ? String(v) : formatTicks(v),
			position: p.get('position') ? Number(p.get('position')) : null,
			points: p.get('points') ? Number(p.get('points')) : null,
			kind: p.has('removed') ? 'removed' : p.has('updated') ? 'updated' : 'saved'
		};
	});

	const ordinal = (n: number) => `#${n}`;


	/** The boss's name as its option shows it: the short name under its category's heading. */
	function shownLabel(c: (typeof choices)[number]) {
		const g = groups.find((x) => x.choices.includes(c));
		return g?.heading === c.category ? c.short : c.label;
	}

	let boardTitle = $derived.by(() => {
		if (!choice || !boss) return 'Where it lands';
		if (levels && levelIndex >= 0) return `${choice.label}, level ${levels[levelIndex].level}+ ${boss.solo ? 'solo' : 'team'}`;
		if (choice.sizes.length > 1) return `${choice.label}, ${sizeWord(teamSize(boss) ?? 0)}`;
		return choice.label;
	});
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
			{#if saved.kind === 'removed'}
				Removed {saved.value} on {saved.boss}. It's kept in the history, and any points it gave stay.
			{:else}
			{saved.kind === 'updated' ? 'Updated' : 'Saved'} {saved.value} on {saved.boss}:
			{#if saved.position}
				{ordinal(saved.position)}.
			{:else}
				not ranked (the member already has a better PB).
			{/if}
			{#if saved.points}
				Each member got +{saved.points} points.
			{/if}
			{/if}
		</p>
	{/if}

	<form
		method="POST"
		action={editing ? '?/update' : '?/create'}
		class="stack-lg"
		use:enhance={({ formData }) => {
			pending = true;
			// datetime-local has no time zone: send the moment it means here.
			if (date) formData.set('date', new Date(date).toISOString());
			return async ({ result, update }) => {
				await update({ reset: false });
				pending = false;
				if (result.type === 'redirect') {
					clearSentence();
					boardVersion++;
				}
			};
		}}
	>
		<input type="hidden" name="boss" value={bossName} />
		{#if editing}<input type="hidden" name="record_id" value={editing.id} />{/if}
		{#if confirmRemove}<input type="hidden" name="removed_value" value={fmt(confirmRemove.value)} />{/if}
		{#each team as id (id)}<input type="hidden" name="user_id" value={id} />{/each}

		<div class="sentence">
			<div class="line">
				<span>{editing ? 'Editing the PB on' : 'A new PB on'}</span>
				<span class="pick"><span class="sizer" aria-hidden="true">{choice ? shownLabel(choice) : 'pick a boss'}</span><select class="inline" value={choice?.key ?? ''} onchange={(e) => pickChoice(e.currentTarget.value)} aria-label="Boss" required>
					<option value="" disabled>pick a boss</option>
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
				</select><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>{#if levels && levelIndex >= 0}
					<span>at level</span>
					<span class="pick"><span class="sizer" aria-hidden="true">{`${levels[levelIndex].level}+`}</span><select class="inline" value={levelIndex} onchange={(e) => setLevel(Number(e.currentTarget.value))} aria-label="Raid level">
						{#each levels as l, i (l.level)}<option value={i}>{l.level}+</option>{/each}
					</select><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="muted">, {boss?.solo ? 'solo' : 'as a team'}</span>
				{:else if choice && choice.sizes.length > 1}
					<span>as a</span>
					<span class="pick"><span class="sizer" aria-hidden="true">{sizeWord(teamSize(boss!) ?? 0).toLowerCase()}</span><select class="inline" value={bossName} onchange={(e) => setBoss(e.currentTarget.value)} aria-label="Team size">
						{#each choice.sizes as b (b.name)}<option value={b.name}>{sizeWord(teamSize(b) ?? 0).toLowerCase()}</option>{/each}
					</select><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
				{/if}
			</div>
			<div class="line">
				<span>{isTime ? 'in' : 'with'}</span>
				<span class="pick"><span class="sizer value-sizer" aria-hidden="true">{value || (isTime ? '1:23.4' : '100')}</span>
				<input
					class="inline"
					name="value"
					bind:value
					placeholder={isTime ? '1:23.4' : '100'}
					autocomplete="off"
					inputmode={isTime ? 'text' : 'numeric'}
					aria-label={valueLabel}
					aria-invalid={parsed && 'error' in parsed ? true : undefined}
					required
				/></span>{#if !isTime}<span> {boss?.value_type}</span>{/if}
				<span>by</span>
				{#each team as id, i (id)}
					<span class="chip-member">
						{byId.get(id)?.label ?? id}
						<button type="button" class="chip-x" aria-label="Remove {byId.get(id)?.label ?? id}" onclick={() => (team = team.filter((_, j) => j !== i))}>×</button>
					</span>
				{/each}
				{#if team.length < capacity}
					<span class="adder">
						<span class="sizer add-sizer" aria-hidden="true">{search || (team.length ? 'add' : 'who ran it?')}</span>
						<input
							class="inline add"
							type="text"
							bind:value={search}
							placeholder={team.length ? 'add' : 'who ran it?'}
							role="combobox"
							aria-controls="member-matches"
							aria-label="Add a member"
							aria-expanded={matches.length > 0}
							autocomplete="off"
							onfocus={() => (adderOpen = true)}
							onclick={() => (adderOpen = true)}
							onblur={() => (adderOpen = false)}
							onkeydown={(e) => {
								// Enter adds the top match instead of submitting the form.
								if (e.key === 'Enter') {
									e.preventDefault();
									if (matches[0]) addMember(matches[0].id);
								} else if (e.key === 'Escape') {
									adderOpen = false;
									search = '';
								} else {
									adderOpen = true;
								}
							}}
						/><svg class="chev plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>
						{#if matches.length}
							<ul class="matches" id="member-matches">
								{#each matches as m (m.id)}
									<li>
										<!-- mousedown keeps focus in the field, so the list stays open for the click. -->
										<button type="button" class="match" onmousedown={(e) => e.preventDefault()} onclick={() => addMember(m.id)}>
											<span class="match-name">{m.label}</span>
											{#if m.rsn && m.rsn !== m.label}<span class="muted small">{m.rsn}</span>{/if}
										</button>
									</li>
								{/each}
							</ul>
						{:else if search.trim()}
							<span class="matches none">No member matches "{search.trim()}".</span>
						{/if}
					</span>
				{/if}
			</div>
			{#if parsed && 'error' in parsed}
				<small class="error">{parsed.error}</small>
			{:else if parsed && isTime && formatTicks(parsed.ticks) !== value.trim()}
				<small class="muted">{value.trim()} reads as {formatTicks(parsed.ticks)}{parsed.ticks * 600 !== rawMs(value) ? ', rounded up to a game tick (0.6 s)' : ''}.</small>
			{:else if fixedSize && fixedSize > 1 && team.length && team.length < fixedSize}
				<small class="muted">{fixedSize - team.length} more {fixedSize - team.length === 1 ? 'member' : 'members'} to add.</small>
			{/if}
		</div>

		<div class="card flush board" aria-live="polite">
			<div class="board-head">{boardTitle}</div>
			<div class="board-body">
				{#if check.state === 'idle'}
					{#if board.state === 'ok'}
						{@render standing(board.ranking, board.positionCount)}
					{:else if board.state === 'loading'}
						<p class="muted">Loading the board…</p>
					{:else if board.state === 'message'}
						<p class="notice notice-error">{board.message}</p>
					{:else}
						<p class="muted">Pick a boss to see its board.</p>
					{/if}
				{:else if check.state === 'loading'}
					<p class="muted">Checking…</p>
				{:else if check.state === 'message'}
					<p class="notice notice-error">{check.message}</p>
				{:else if preview}
					{@render result(preview)}
				{/if}
			</div>
			<div class="board-foot">
				<label class="foot-date">
					Date
					<input type="datetime-local" name="date" bind:value={date} max={new Date().toISOString().slice(0, 16)} aria-describedby="date-hint" />
					<span id="date-hint" class="muted small">{date ? '' : 'now'}</span>
				</label>
				{#if editing}
					<span class="muted small foot-note">Points it gave stay as they are.</span>
				{:else}
				<label class="checkbox">
					<input type="checkbox" name="award_points" bind:checked={awardPoints} />
					<span>
						Give PB points
						{#if check.state === 'ok' && check.preview.position === 1 && check.preview.points_per_member}
							<span class="muted small">(+{check.preview.points_per_member} each, it takes #1)</span>
						{:else}
							<span class="muted small">(only if it takes #1)</span>
						{/if}
					</span>
				</label>
				{/if}
				{#if editing}
					<button type="button" class="secondary outline" onclick={clearSentence}>Cancel</button>
					<button type="submit" disabled={pending || !ready}>Save changes</button>
				{:else}
					<button type="submit" disabled={pending || !ready}>Save PB</button>
				{/if}
			</div>
		</div>
	</form>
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
					{#if p.position === 1 && p.points_per_member && !editing}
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
									<tr class="gap"><td colspan="5" class="muted text-center">…</td></tr>
								{:else}
									<tr class={{ new: r.new, 'off-board': r.position > p.position_count }}>
										<td class="num mono">{ordinal(r.position)}</td>
										<td class="mono">{fmt(r.value)}</td>
										<td class="truncate">{(r.user_ids ?? []).map(nameOf).join(', ')}</td>
										<td class="muted small nowrap">{r.new ? (editing ? 'edited' : 'new') : formatDate(r.date)}</td>
										<td class="row-actions">{#if !r.new}{@render rowActions(r)}{/if}</td>
									</tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
{/snippet}

{#snippet standing(ranking: RankedRecord[], positionCount: number)}
	<p class="muted small">
		{#if ranking.length}
			Finish the sentence to see where it lands, or edit or remove a PB below.
		{:else}
			No PBs on this board yet. Finish the sentence to add the first.
		{/if}
	</p>
	{#if ranking.length}
		<div class="table-wrapper">
			<table class="table preview">
				<tbody>
					{#each ranking as r (r.record_id)}
						<tr class={{ 'off-board': r.position > positionCount, editing: editing?.id === r.record_id }}>
							<td class="num mono">{ordinal(r.position)}</td>
							<td class="mono">{fmt(r.value)}</td>
							<td class="truncate">{(r.user_ids ?? []).map(nameOf).join(', ')}</td>
							<td class="muted small nowrap">{editing?.id === r.record_id ? 'editing' : formatDate(r.date)}</td>
							<td class="row-actions">{@render rowActions(r)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
{/snippet}

{#snippet rowActions(r: RankedRecord)}
	{#if r.record_id != null}
		{#if confirmRemove?.record_id === r.record_id}
			<span class="confirm">
				<span class="small">Remove {fmt(r.value)}? It stays in the history.</span>
				<button type="button" class="row-btn" onclick={() => (confirmRemove = null)}>Keep</button>
				<button type="submit" class="row-btn danger" formaction="?/remove" formnovalidate name="remove_id" value={r.record_id} disabled={pending}>Remove PB</button>
			</span>
		{:else}
			<button type="button" class="row-btn" onclick={() => startEdit(r)} aria-label="Edit {fmt(r.value)}">Edit</button>
			<button type="button" class="row-btn" onclick={() => (confirmRemove = r)} aria-label="Remove {fmt(r.value)}">Remove</button>
		{/if}
	{/if}
{/snippet}


<style>
	@media (max-width: 52rem) {
		}
	form label {
		margin: 0;
	}
	.checkbox {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	.checkbox input {
		flex: none;
		margin: 0;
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
	/* Lines the stepper's buttons up with the select beside it. */
	@media (max-width: 480px) {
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
	.sentence .line {
		margin: 0;
		font-size: clamp(1.375rem, 2.6vw, 1.875rem);
		line-height: 1.9;
		font-weight: 600;
		max-width: 62rem;
	}
	.sentence select.inline,
	.sentence input.inline {
		display: inline-block;
		width: auto;
		max-width: none;
		height: auto;
		margin: 0;
		padding: 0 0.15em;
		font: inherit;
		font-weight: 800;
		font-stretch: 112%;
		color: var(--color-accent-text);
		background: transparent;
		border: 0;
		border-bottom: 2px solid var(--color-accent);
		border-radius: 0;
		box-shadow: none;
		vertical-align: baseline;
	}
	.sentence select.inline {
		appearance: none;
		background-image: none;
		cursor: pointer;
		padding-right: 0.15em;
	}
	.sentence select.inline option,
	.sentence select.inline optgroup {
		font-size: 1rem;
		color: var(--color-text);
		background: var(--color-surface);
	}
	.sentence input.inline::placeholder {
		color: color-mix(in srgb, var(--color-accent-text) 45%, transparent);
	}
	.sentence input.add {
		position: absolute;
		inset: 0;
		width: 100%;
		min-width: 0;
		border-bottom-style: dashed;
		padding-right: 1.1em;
		cursor: pointer;
	}
	.add-sizer {
		min-width: 2ch;
	}
	.adder {
		position: relative;
		display: inline-block;
	}
	/*
	 * A dropdown word is as wide as its text: a hidden copy of the word sets the
	 * width, and the select lies over it.
	 */
	.pick {
		position: relative;
		display: inline-block;
		vertical-align: baseline;
	}
	.sizer {
		display: inline-block;
		visibility: hidden;
		white-space: pre;
		padding: 0 1.1em 0 0.15em;
		font-weight: 800;
		font-stretch: 112%;
		border-bottom: 2px solid transparent;
	}
	.value-sizer {
		padding-right: 0.15em;
	}
	.sentence .pick input.inline {
		position: absolute;
		inset: 0;
		width: 100%;
		min-width: 0;
	}
	.sentence .pick select.inline {
		position: absolute;
		inset: 0;
		width: 100%;
		min-width: 0;
		padding-right: 1.1em;
	}
	/* The chevron after a dropdown word, and the plus after "who ran it?". */
	.chev {
		position: absolute;
		right: 0.1em;
		top: 50%;
		width: 0.7em;
		height: 0.7em;
		transform: translateY(-40%);
		color: var(--color-accent-text);
		pointer-events: none;
	}
	.chev.plus {
		width: 0.6em;
		height: 0.6em;
	}
	/* Focus thickens the underline instead of drawing a box around the word. */
	/* An unreadable value stays visible: red, with a dashed underline, and no Pico icon. */
	.sentence input.inline[aria-invalid='true'] {
		color: var(--color-danger);
		border-bottom: 2px dashed var(--color-danger);
		background-image: none;
		/* Pico reserves room for its icon with !important padding. */
		padding-right: 0.15em !important;
		padding-inline-start: 0.15em !important;
		padding-inline-end: 0.15em !important;
	}
	.sentence .inline:focus,
	.sentence .inline:focus-visible {
		outline: none;
		box-shadow: 0 2px 0 0 var(--color-accent);
	}
	.chip-member {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		vertical-align: middle;
		margin: 0 0.15em;
		padding: 2px 4px 2px 14px;
		font-size: 0.66em;
		font-weight: 700;
		line-height: 1.4;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		border-radius: 999px;
	}
	.chip-x {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.6em;
		height: 1.6em;
		padding: 0;
		margin: 0;
		font-size: 1.1em;
		line-height: 1;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-muted);
	}
	.chip-x:hover {
		background: var(--color-border);
		color: var(--color-text);
	}
	.adder .matches {
		position: absolute;
		top: 100%;
		left: 0;
		z-index: 5;
		min-width: 16rem;
		font-size: 1rem;
		line-height: 1.5;
		font-weight: 400;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);
	}
	.adder .matches.none {
		display: block;
		padding: var(--space-2) var(--space-3);
		color: var(--color-text-muted);
	}
	.board {
		overflow: visible;
		padding: 0;
	}
	.board-head {
		padding: var(--space-3) var(--space-5);
		font-size: 0.875rem;
		color: var(--color-text-muted);
		border-bottom: 1px solid var(--color-border);
	}
	.board-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4) var(--space-5);
	}
	.board-body > p {
		margin: 0;
	}
	.board-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3) var(--space-5);
		padding: var(--space-4) var(--space-5);
		border-top: 1px solid var(--color-border);
		background: color-mix(in srgb, var(--color-bg) 50%, var(--color-surface));
		border-radius: 0 0 var(--radius-lg, 12px) var(--radius-lg, 12px);
	}
	.foot-date {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: 0.875rem;
		color: var(--color-text-muted);
	}
	.foot-date input {
		width: auto;
		margin: 0;
		padding: var(--space-1) var(--space-2);
		height: auto;
		font-size: 0.875rem;
	}
	.board-foot .checkbox {
		flex: 1 1 14rem;
		margin: 0;
	}
	.board-foot button {
		width: auto;
		margin: 0;
	}
	.board-foot button:first-of-type {
		margin-left: auto;
	}
	.foot-note {
		flex: 1 1 14rem;
	}
	.preview tr.editing td {
		background: color-mix(in srgb, var(--color-accent) 10%, transparent);
	}
	.row-actions {
		width: 1%;
		white-space: nowrap;
		text-align: right;
	}
	.confirm {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}
	.row-btn {
		width: auto;
		margin: 0;
		padding: 2px var(--space-2);
		font-size: 0.8125rem;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-text-muted);
	}
	.row-btn:hover {
		color: var(--color-text);
		border-color: var(--color-border);
	}
	.row-btn.danger {
		color: #fff;
		background: var(--color-danger);
		border-color: var(--color-danger);
	}
	/* Row actions show on hover or focus, and always on touch screens. */
	@media (hover: hover) {
		.preview tr:not(:hover):not(:focus-within) .row-actions > .row-btn {
			opacity: 0;
		}
	}
</style>

<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { formatPoints } from '#lib/format/points.ts';
	import { roleColor } from '#lib/format/role.ts';
	import type { Payout } from '#lib/api/client.ts';
	import type { GuildRankResponse } from '#lib/api/types.ts';
	import { noticeMessages, type Given } from '#lib/format/points-notice.ts';
	import DiscordMessage from '#lib/components/admin/DiscordMessage.svelte';
	import { MAX_TIERS } from './limits.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Source = 'wom' | 'role' | 'pick';
	const SOURCES: { key: Source; label: string }[] = [
		{ key: 'wom', label: 'WOM competition' },
		{ key: 'role', label: 'Role' },
		{ key: 'pick', label: 'Pick members' }
	];
	let source = $derived((page.url.searchParams.get('source') ?? 'wom') as Source);
	let givenPoints = $derived(page.url.searchParams.get('given'));
	let givenMembers = $derived(page.url.searchParams.get('members'));
	let notice = $derived(page.url.searchParams.get('notice'));

	/** "Post in Discord" stays as this browser last left it. */
	const NOTIFY_STORE = 'admin-points-notify';
	let notifyDiscord = $state(
		typeof localStorage !== 'undefined' && localStorage.getItem(NOTIFY_STORE) === '1'
	);
	$effect(() => {
		localStorage.setItem(NOTIFY_STORE, notifyDiscord ? '1' : '0');
	});

	let names = $derived(new Map(data.members.map((m) => [m.id, m.label])));
	let pending = $state(false);
	const submit = () => {
		pending = true;
		return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			// Giving points changes what a preview says (already_paid): ask again.
			previews.clear();
			given++;
			pending = false;
		};
	};

	const sourceHref = (s: Source) => (s === 'wom' ? '/admin/points' : `/admin/points?source=${s}`);
	const plural = (n: number, one: string, many: string) => `${formatPoints(n)} ${n === 1 ? one : many}`;

	// ---------- WOM competition ----------

	type Tier = { points: number; cut: number | null };
	const STORE = 'admin-points-rule';
	/** The amounts start from whatever was given last time on this browser. */
	function lastRule(): { tiers: Tier[]; placements: number[] } {
		const fallback = { tiers: [{ points: 5, cut: null }], placements: [0, 0, 0] };
		if (typeof localStorage === 'undefined') return fallback;
		try {
			const r = JSON.parse(localStorage.getItem(STORE) ?? 'null');
			if (Array.isArray(r?.tiers) && r.tiers.length && Array.isArray(r.placements)) {
				// Cutoffs depend on the competition, so they always start empty.
				return { tiers: r.tiers.map((t: Tier) => ({ points: t.points, cut: null })), placements: r.placements };
			}
		} catch {
			/* ignore */
		}
		return fallback;
	}
	const start = lastRule();
	let tiers = $state<Tier[]>(start.tiers);
	let placements = $state<number[]>(start.placements);
	let excluded = $state<string[]>([]);
	let hot = $state<string | null>(null);

	let competitionId = $state<number | null>(null);
	let competition = $derived(
		data.competitions.find((c) => c.id === competitionId) ??
			data.competitions.find((c) => c.status === 'finished') ??
			data.competitions[0] ??
			null
	);
	const UNITS = { xp: 'XP', kc: 'KC', clues: 'clues', score: 'score', hours: 'hours' } as const;
	const STEPS = { xp: 10000, kc: 5, clues: 5, score: 1, hours: 1 } as const;
	let unit = $derived(competition ? UNITS[competition.unit] : 'XP');
	let step = $derived(competition ? STEPS[competition.unit] : 1);
	let reason = $state('');
	let reasonFor = $state<number | null>(null);
	$effect(() => {
		// A new competition starts with its title as the reason.
		if (competition && reasonFor !== competition.id) {
			reason = competition.title;
			reasonFor = competition.id;
			excluded = [];
		}
	});

	let rule = $derived({
		tiers: tiers.map((t) => ({ points: t.points || 0, min_gained: t.cut ?? null })),
		placements: placements.map((p) => p || 0),
		exclude_user_ids: excluded
	});

	type Check =
		| { state: 'idle' }
		| { state: 'loading' }
		| { state: 'message'; message: string }
		| { state: 'ok'; payout: Payout; body: string };
	let check = $state<Check>({ state: 'idle' });

	/**
	 * Previews already fetched, by request body, for this page's lifetime:
	 * going back to a competition shows it without asking the API (or Wise
	 * Old Man) again. Emptied after giving points, since already_paid changes.
	 */
	const previews = new Map<string, Payout>();
	/** Bumped after each give so the preview is fetched again. */
	let given = $state(0);

	/** The request the current competition and rule would make. */
	let body = $derived(
		source === 'wom' && competition ? JSON.stringify({ competition_id: competition.id, rule }) : null
	);

	$effect(() => {
		void given;
		if (body === null) {
			check = { state: 'idle' };
			return;
		}
		const want = body;
		const hit = previews.get(want);
		if (hit) {
			check = { state: 'ok', payout: hit, body: want };
			return;
		}
		// Only body decides when this runs; check is read, not followed.
		const shown = untrack(() => check);
		if (shown.state !== 'ok') check = { state: 'loading' };
		// Rule edits wait for typing to stop; a new competition loads at once.
		const switched = shown.state === 'ok' && shown.payout.competition.id !== untrack(() => competition?.id);
		const ctl = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const res = await fetch('/admin/points/preview', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: want,
					signal: ctl.signal
				});
				const out = await res.json();
				if (out.payout) {
					previews.set(want, out.payout);
					check = { state: 'ok', payout: out.payout, body: want };
				} else {
					check = { state: 'message', message: out.message ?? `Preview failed (${res.status}).` };
				}
			} catch {
				if (!ctl.signal.aborted) check = { state: 'message', message: 'Preview failed. Try again.' };
			}
		}, switched ? 0 : 300);
		return () => {
			clearTimeout(timer);
			ctl.abort();
		};
	});

	/** The payout shown was worked out for another competition or rule. */
	let stale = $derived(check.state === 'ok' && check.body !== body);

	/**
	 * The unit and cutoffs of the payout on screen, which while loading are the
	 * previous competition's and rule's, not the ones being picked.
	 */
	let shownUnit = $derived(check.state === 'ok' ? UNITS[check.payout.competition.unit] : unit);
	let shownCuts = $derived.by((): (number | null)[] => {
		if (check.state !== 'ok') return [];
		const sent = JSON.parse(check.body) as { rule: { tiers: { min_gained: number | null }[] } };
		return sent.rule.tiers.map((t) => t.min_gained);
	});
	let payout = $derived(check.state === 'ok' ? check.payout : null);
	const PLACE = ['1st', '2nd', '3rd'];
	const STATUS: Record<string, string> = {
		below_cutoff: 'Below the cutoff',
		excluded: 'Left out',
		not_member: 'Not linked to a member',
		not_activated: 'Not activated',
		already_paid: 'Already given',
		alt_account: 'Counted on their main account'
	};

	let rows = $derived(
		(payout?.rows ?? []).map((r) => ({
			...r,
			key: `${r.wom_player_id}`,
			name: (r.user_id && names.get(r.user_id)) || r.rsn,
			placeText: r.place && r.place <= placements.length ? ordinal(r.place) : '',
			lit:
				(r.status === 'awarded' && r.tier_index !== null && hot === `t${r.tier_index}`) ||
				(r.place !== null && hot === `p${r.place}` && r.bonus > 0)
		}))
	);
	/** Width of an inline number field: its digits plus room for the cursor. */
	const fit = (v: number | null | undefined, min = 1) => `${Math.max(min, String(v ?? '').length) + 1.2}ch`;
	function ordinal(n: number) {
		return PLACE[n - 1] ?? `${n}th`;
	}
	function toggle(userId: string) {
		excluded = excluded.includes(userId) ? excluded.filter((i) => i !== userId) : [...excluded, userId];
	}
	function addTier() {
		const last = tiers[tiers.length - 1];
		tiers = [...tiers, { points: (last?.points ?? 0) + 5, cut: null }];
	}
	function removeTier(i: number) {
		tiers = tiers.filter((_, j) => j !== i);
		hot = null;
	}
	function remember() {
		try {
			localStorage.setItem(STORE, JSON.stringify({ tiers, placements }));
		} catch {
			/* ignore */
		}
	}

	let canGive = $derived(
		!!payout && !stale && payout.competition.status === 'finished' && !payout.already_paid && payout.totals.points > 0
	);
	let blocker = $derived.by(() => {
		if (!payout) return '';
		if (payout.already_paid) return 'Points were already given for this competition.';
		if (payout.competition.status !== 'finished') {
			return `It ends ${new Date(payout.competition.ends_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}; points can be given after that.`;
		}
		return '';
	});

	const dates = (a: string, b: string) => {
		const f = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
		return `${f(a)} to ${f(b)}`;
	};
	const STATE = { upcoming: 'not started', ongoing: 'running now', finished: 'ended' } as const;

	// ---------- role and pick members ----------

	let customPoints = $state(10);
	let customReason = $state('');
	let roleId = $state('');
	let roleExcluded = $state<string[]>([]);
	let roleHolders = $derived(roleId && data.roleMembers ? (data.roleMembers[roleId] ?? []) : []);
	let roleName = $derived(data.roles?.find((r) => r.id === roleId)?.name ?? '');

	let picked = $state<string[]>([]);
	let search = $state('');
	let matches = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!q) return [];
		return data.members
			.filter((m) => !picked.includes(m.id))
			.filter((m) => m.label.toLowerCase().includes(q) || m.rsn?.toLowerCase().includes(q))
			.slice(0, 8);
	});

	function pick(id: string) {
		picked = [...picked, id];
		search = '';
	}

	let customIds = $derived(
		source === 'role' ? roleHolders.filter((i) => !roleExcluded.includes(i)) : picked
	);

	/** What "Post in Discord" would send, built by the same code the server posts with. */
	let pointsNow = $derived(new Map(data.members.map((m) => [m.id, m.points])));
	function previewOf(reason: string, given: Given[]): string[] {
		return noticeMessages(
			reason,
			given,
			data.ranks as unknown as GuildRankResponse[],
			names
		);
	}
	let payoutPreview = $derived.by(() => {
		if (!notifyDiscord || !payout) return [];
		const given = (payout.rows ?? [])
			.filter((r) => r.status === 'awarded' && r.user_id && r.total !== 0)
			.map((r) => ({
				user_id: r.user_id!,
				given: r.total,
				total: (pointsNow.get(r.user_id!) ?? 0) + r.total,
				fallback: r.rsn
			}));
		return previewOf(reason, given);
	});
	let customPreview = $derived.by(() => {
		if (!notifyDiscord || !customPoints || customIds.length === 0) return [];
		const given = customIds.map((id) => ({
			user_id: id,
			given: customPoints,
			total: (pointsNow.get(id) ?? 0) + customPoints
		}));
		return previewOf(customReason, given);
	});
</script>

<svelte:head>
	<title>Give points — Admin — Tectonic</title>
</svelte:head>

{#snippet preview(messages: string[])}
	{#if messages.length > 0}
		<div class="preview stack-sm">
			<p class="tiny muted">Discord preview{messages.length > 1 ? ` · ${messages.length} messages` : ''}</p>
			{#each messages as m, i (i)}
				<DiscordMessage content={m} />
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet notifyBox()}
	{#if data.pointsChannel}
		<label class="notify">
			<input type="checkbox" name="notify" bind:checked={notifyDiscord} />
			Post in {data.pointsChannel.name ? `#${data.pointsChannel.name}` : 'the points channel'}
		</label>
	{:else}
		<a class="small muted" href="/admin/settings">Set a points channel to post in Discord</a>
	{/if}
{/snippet}

<section class="stack-lg">
	<div>
		<a href="/admin" class="small muted">← Admin</a>
		<h1 class="display">Give points</h1>
	</div>

	{#if form?.message}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{:else if givenPoints}
		<p class="notice notice-ok" role="status">
			Gave {plural(Number(givenPoints), 'point', 'points')} to {plural(Number(givenMembers), 'member', 'members')}.
			{#if notice === 'posted'}Posted in Discord.{/if}
		</p>
		{#if notice === 'failed'}
			<p class="notice notice-warn" role="alert">
				The points were given, but the Discord post failed. Check that the bot can send messages in the points channel.
			</p>
		{/if}
	{/if}

	<div>
		<h2 class="step-title">Who gets points</h2>
		<nav class="segmented" aria-label="Who gets points">
			{#each SOURCES as s (s.key)}
				<a href={sourceHref(s.key)} aria-current={source === s.key ? 'page' : undefined}>{s.label}</a>
			{/each}
		</nav>
	</div>

	{#if source === 'wom'}
		{#if !data.groupSet}
			<p class="notice notice-warn">
				Set the clan's WOM group in <a href="/admin/settings">Settings</a> to list its competitions.
			</p>
		{:else if data.competitionsError}
			<p class="notice notice-error" role="alert">{data.competitionsError}</p>
		{:else if data.competitions.length === 0}
			<div class="empty-state">The WOM group has no competitions yet.</div>
		{:else}
			<div>
				<div class="row-between">
					<h2 class="step-title" id="recent">Recent competitions</h2>
					<span class="cluster">
						{#if data.offset > 0}
							<a class="small muted" href="/admin/points?offset={Math.max(0, data.offset - data.pageSize)}">Newer</a>
						{/if}
						{#if data.offset + data.pageSize < data.total}
							<a class="small muted" href="/admin/points?offset={data.offset + data.pageSize}">Show older</a>
						{/if}
					</span>
				</div>
				<div class="comps" role="radiogroup" aria-labelledby="recent">
					{#each data.competitions as c (c.id)}
						<button
							type="button"
							role="radio"
							aria-checked={competition?.id === c.id}
							class={['comp', { on: competition?.id === c.id }]}
							onclick={() => (competitionId = c.id)}
						>
							<span class="comp-title">{c.title}</span>
							<span class="comp-meta">
								{dates(c.starts_at, c.ends_at)}, {STATE[c.status]}, {plural(c.participant_count, 'took part', 'took part')}
							</span>
						</button>
					{/each}
				</div>
			</div>

			<form method="POST" action="?/payout" use:enhance={() => { remember(); return submit(); }} class="stack">
				<input type="hidden" name="competition_id" value={competition?.id ?? ''} />
				<input type="hidden" name="rule" value={JSON.stringify(rule)} />

				<div class="sentence">
					{#each tiers as t, i (i)}
						<span class="line">
							<span>{i === 0 ? 'Give' : 'or'}</span>
							<input
								class="num"
								type="number"
								min="0"
								step="5"
								bind:value={t.points}
								style:width={fit(t.points)}
								onfocus={() => (hot = `t${i}`)}
								onblur={() => (hot = null)}
								onmouseenter={() => (hot = `t${i}`)}
								onmouseleave={() => (hot = null)}
								aria-label={i === 0 ? 'Points for everyone who qualifies' : `Points for tier ${i + 1}`}
							/>
							<span>{i === 0 ? 'points to everyone with' : 'points with'}</span>
							<input
								class="num"
								type="number"
								min="0"
								{step}
								placeholder={i === 0 ? 'any' : '?'}
								bind:value={t.cut}
								style:width={fit(t.cut, i === 0 ? 3 : 1)}
								onfocus={() => (hot = `t${i}`)}
								onblur={() => (hot = null)}
								onmouseenter={() => (hot = `t${i}`)}
								onmouseleave={() => (hot = null)}
								aria-label={`${unit} needed for tier ${i + 1}`}
							/>
							<span>{unit}{t.cut == null || (t.cut as unknown) === '' ? '' : ' or more'},</span>
							{#if i > 0}
								<button type="button" class="icon-btn" onclick={() => removeTier(i)} aria-label="Remove tier {i + 1}">
									<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
								</button>
							{/if}
						</span>
					{/each}
					<span class="line">
						plus
						{#each placements as _, i (i)}
							<input
								class="num"
								type="number"
								min="0"
								step="5"
								bind:value={placements[i]}
								style:width={fit(placements[i])}
								onfocus={() => (hot = `p${i + 1}`)}
								onblur={() => (hot = null)}
								onmouseenter={() => (hot = `p${i + 1}`)}
								onmouseleave={() => (hot = null)}
								aria-label="Extra for {ordinal(i + 1)}"
							/>
							<span>for {ordinal(i + 1)}{i < placements.length - 2 ? ',' : i === placements.length - 2 ? ', and' : '.'}</span>
						{/each}
					</span>
				</div>
				{#if tiers.length < MAX_TIERS}
					<div>
						<button type="button" class="secondary outline small-btn" onclick={addTier}>Add a higher tier</button>
					</div>
				{/if}

				{#if check.state === 'message'}
					<p class="notice notice-error" role="alert">{check.message}</p>
				{:else if check.state === 'loading'}
					<p class="muted small" role="status">Checking who qualifies…</p>
				{:else if stale}
					<p class="muted small" role="status">
						{payout && competition && payout.competition.id !== competition.id
							? `Loading ${competition.title}…`
							: 'Updating…'}
					</p>
				{/if}

				{#if payout}
					<div class={['card', 'flush', { stale }]}>
						<div class="table-scroll">
							<table class="table preview">
								<thead>
									<tr>
										<th scope="col" class="wide-only">Place</th>
										<th scope="col">Member</th>
										<th scope="col" class="num-col wide-only">Gained</th>
										<th scope="col">Made of</th>
										<th scope="col" class="num-col">Gets</th>
										<th scope="col"><span class="visually-hidden">Include</span></th>
									</tr>
								</thead>
								<tbody>
									{#each rows as r (r.key)}
										<tr class={{ lit: r.lit, out: r.status !== 'awarded' }}>
											<td class="place wide-only">{r.placeText}</td>
											<th scope="row">
												<span class={{ struck: r.status === 'excluded' }}>{r.name}</span>
												{#if r.name !== r.rsn}<span class="muted small"> {r.rsn}</span>{/if}
											</th>
											<td class="num-col wide-only">{formatPoints(r.gained)} {shownUnit}</td>
											<td>
												<span class="parts">
													{#if r.status === 'awarded' && r.tier_points > 0}
														<span class={['part', { hot: hot === `t${r.tier_index}` }]}>
															{r.tier_points}{shownCuts[r.tier_index ?? 0] ? ` for ${formatPoints(shownCuts[r.tier_index ?? 0] ?? 0)}+ ${shownUnit}` : ' took part'}
														</span>
													{/if}
													{#if r.status === 'awarded' && r.bonus > 0}
														<span class={['part', { hot: hot === `p${r.place}` }]}>{r.bonus} for {r.placeText}</span>
													{/if}
													{#if STATUS[r.status]}<span class="muted small">{STATUS[r.status]}</span>{/if}
												</span>
											</td>
											<td class="num-col total">{r.total ? `+${r.total}` : ''}</td>
											<td class="include">
												{#if r.user_id && (r.status === 'awarded' || r.status === 'excluded')}
													{@const id = r.user_id}
													<button type="button" class="link-btn" onclick={() => toggle(id)}>
														{r.status === 'excluded' ? 'Add back' : 'Leave out'}
														<span class="visually-hidden">{r.name}</span>
													</button>
												{/if}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
						<div class="give-bar">
							<input type="text" name="reason" maxlength="500" bind:value={reason} aria-label="Reason, shown in points history" />
							{@render notifyBox()}
							<button type="submit" disabled={pending || !canGive}>
								Give {plural(payout.totals.points, 'point', 'points')} to {plural(payout.totals.members, 'member', 'members')}
							</button>
						</div>
						{@render preview(payoutPreview)}
					</div>
					{#if blocker}<p class="muted small">{blocker}</p>{/if}
				{/if}
			</form>
		{/if}
	{:else}
		{#if data.roleMembers === null && source === 'role'}
			<p class="notice notice-warn">Couldn't load the Discord members, so roles can't be used right now.</p>
		{/if}
		<form method="POST" action="?/custom" use:enhance={submit} class="stack">
			{#each customIds as id (id)}
				<input type="hidden" name="user_id" value={id} />
			{/each}

			<div class="sentence">
				<span class="line">
					<span>Give</span>
					<input class="num" type="number" name="points" step="5" required bind:value={customPoints} style:width={fit(customPoints)} aria-label="Points each" />
					<span>points to</span>
					{#if source === 'role'}
						<span>everyone with</span>
						<select name="role" class="inline-select" bind:value={roleId} disabled={!data.roles || !data.roleMembers} aria-label="Role" style:color={roleColor(data.roles?.find((r) => r.id === roleId)?.color)}>
							<option value="" disabled>a role</option>
							{#each data.roles ?? [] as r (r.id)}
								<option value={r.id} style:color={roleColor(r.color)}>@{r.name}</option>
							{/each}
						</select><span>.</span>
					{:else}
						<span>{picked.length === 0 ? 'the members you add.' : picked.length === 1 ? 'this member.' : `these ${picked.length} members.`}</span>
					{/if}
				</span>
			</div>

			{#if source === 'pick'}
				<div class="picker">
					<input
						type="search"
						bind:value={search}
						placeholder="Search members"
						aria-label="Find a member"
						autocomplete="off"
						onkeydown={(e) => {
							// Enter adds the top match instead of submitting the form.
							if (e.key === 'Enter') {
								e.preventDefault();
								if (matches[0]) pick(matches[0].id);
							}
						}}
					/>
					{#if matches.length}
						<ul class="matches">
							{#each matches as m (m.id)}
								<li>
									<button type="button" class="match" onclick={() => pick(m.id)}>
										<span class="match-name">{m.label}</span>
										{#if m.rsn && m.rsn !== m.label}<span class="muted small">{m.rsn}</span>{/if}
										<span class="match-add">Add</span>
									</button>
								</li>
							{/each}
						</ul>
					{:else if search.trim()}
						<p class="muted small">No member matches "{search.trim()}".</p>
					{/if}
				</div>
			{/if}

			{#if (source === 'role' && roleId) || (source === 'pick' && picked.length)}
				<div class="card flush">
					<ul class="people">
						{#if source === 'role'}
							{#each roleHolders as id (id)}
								{@const out = roleExcluded.includes(id)}
								<li class={{ out }}>
									<span class={{ struck: out }}>{names.get(id) ?? id}</span>
									<span class="total">{out ? '' : `${customPoints > 0 ? '+' : ''}${customPoints}`}</span>
									<button type="button" class="link-btn" onclick={() => (roleExcluded = out ? roleExcluded.filter((i) => i !== id) : [...roleExcluded, id])}>
										{out ? 'Add back' : 'Leave out'}<span class="visually-hidden"> {names.get(id) ?? id}</span>
									</button>
								</li>
							{:else}
								<li class="muted">Nobody in the clan has @{roleName}.</li>
							{/each}
						{:else}
							{#each picked as id (id)}
								<li>
									<span>{names.get(id) ?? id}</span>
									<span class="total">{customPoints > 0 ? '+' : ''}{customPoints}</span>
									<button type="button" class="link-btn" onclick={() => (picked = picked.filter((i) => i !== id))}>
										Remove<span class="visually-hidden"> {names.get(id) ?? id}</span>
									</button>
								</li>
							{/each}
						{/if}
					</ul>
					<div class="give-bar">
						<input type="text" name="reason" maxlength="500" required bind:value={customReason} placeholder="Reason" aria-label="Reason, shown in points history" />
						{@render notifyBox()}
						<button type="submit" disabled={pending || customIds.length === 0 || !customPoints}>
							Give {plural(customPoints * customIds.length, 'point', 'points')} to {plural(customIds.length, 'member', 'members')}
						</button>
					</div>
					{@render preview(customPreview)}
				</div>
			{/if}
		</form>
	{/if}
</section>

<style>
	.step-title {
		margin: 0 0 var(--space-2);
		font-size: 0.9375rem;
		font-weight: 700;
	}
	.segmented {
		display: inline-flex;
		justify-content: flex-start;
		flex-wrap: wrap;
		gap: var(--space-1);
		padding: var(--space-1);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
	}
	.segmented a {
		margin: 0;
		padding: var(--space-2) var(--space-4);
		border-radius: var(--radius);
		font-weight: 600;
		color: var(--color-text-muted);
	}
	.segmented a[aria-current='page'] {
		background: var(--color-surface-2);
		color: var(--color-text);
	}
	.comps {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	.comp {
		flex: 1 1 14rem;
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 0;
		padding: var(--space-3) var(--space-4);
		text-align: left;
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		width: auto;
	}
	.comp:hover {
		border-color: var(--color-text-muted);
	}
	.comp.on {
		border-color: var(--color-accent);
		background: var(--color-surface-2);
	}
	.comp-title {
		font-weight: 700;
	}
	.comp-meta {
		font-size: 0.8125rem;
		color: var(--color-text-muted);
	}
	.sentence {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		font-size: clamp(1.25rem, 0.9rem + 1.4vw, 1.75rem);
		font-weight: 500;
		line-height: 1.5;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.3em;
	}
	.num {
		margin: 0;
		padding: 0 2px;
		height: auto;
		font: inherit;
		font-weight: 800;
		font-stretch: 112%;
		text-align: center;
		color: var(--color-accent-text);
		background: transparent;
		border: 0;
		border-bottom: 2px solid var(--color-accent);
		border-radius: 0;
		-moz-appearance: textfield;
		appearance: textfield;
	}
	.num::-webkit-inner-spin-button,
	.num::-webkit-outer-spin-button {
		display: none;
	}
	.num::placeholder {
		color: var(--color-text-muted);
		font-weight: 500;
	}
	.inline-select {
		width: auto;
		margin: 0;
		padding: 0 2rem 0 4px;
		height: auto;
		font: inherit;
		font-weight: 800;
		color: var(--color-accent-text);
		background-color: transparent;
		border: 0;
		border-bottom: 2px solid var(--color-accent);
		border-radius: 0;
	}
	.icon-btn {
		align-self: center;
		width: 2rem;
		height: 2rem;
		margin: 0;
		padding: 0;
		display: grid;
		place-items: center;
		background: transparent;
		border: 0;
		color: var(--color-text-muted);
	}
	.icon-btn:hover {
		color: var(--color-text);
		background: var(--color-surface-2);
	}
	.small-btn {
		width: auto;
		padding: var(--space-1) var(--space-3);
		font-size: 0.875rem;
	}
	.flush {
		padding: 0;
		overflow: hidden;
	}
	.table-scroll {
		overflow-x: auto;
	}
	.preview {
		margin: 0;
		min-width: 40rem;
	}
	.preview th,
	.preview td {
		vertical-align: middle;
	}
	.preview th[scope='row'] {
		font-weight: 600;
		color: var(--color-text);
	}
	@media (max-width: 640px) {
		.preview {
			min-width: 0;
		}
		.preview .wide-only {
			display: none;
		}
		.preview th,
		.preview td {
			padding: var(--space-2) var(--space-1);
		}
		.preview .link-btn {
			padding: var(--space-1);
		}
	}
	.preview tr.out th[scope='row'],
	.preview tr.out td {
		color: var(--color-text-muted);
	}
	.preview tr.lit > * {
		background: color-mix(in srgb, var(--color-accent) 10%, transparent);
	}
	.place {
		font-weight: 700;
		white-space: nowrap;
	}
	.num-col {
		text-align: right;
		white-space: nowrap;
	}
	.total {
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.parts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		align-items: center;
	}
	.part {
		padding: 0 var(--space-2);
		font-size: 0.8125rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		white-space: nowrap;
	}
	.part.hot {
		border-color: var(--color-accent);
	}
	.struck {
		text-decoration: line-through;
	}
	.include {
		text-align: right;
	}
	.link-btn {
		width: auto;
		margin: 0;
		padding: var(--space-1) var(--space-2);
		font-size: 0.875rem;
		background: transparent;
		border: 0;
		color: var(--color-text-muted);
		white-space: nowrap;
	}
	.link-btn:hover {
		color: var(--color-text);
		background: var(--color-surface-2);
	}
	.give-bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-3) var(--space-4);
		background: var(--color-surface-2);
		border-top: 1px solid var(--color-border);
	}
	.give-bar input {
		flex: 1 1 14rem;
		margin: 0;
	}
	.preview {
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-border);
	}
	.preview p {
		margin: 0;
	}
	.stale {
		opacity: 0.5;
		transition: opacity 120ms ease;
	}
	.notify {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		margin: 0;
		white-space: nowrap;
		font-size: 0.875rem;
	}
	.notify input {
		flex: none;
		width: 1.25em;
		height: 1.25em;
		margin: 0;
	}
	.give-bar button {
		width: auto;
		margin: 0;
	}
	.picker {
		max-width: 28rem;
	}
	.picker input {
		margin: 0;
	}
	.matches,
	.people {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.matches li {
		list-style: none;
	}
	.matches {
		margin-top: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
		overflow: hidden;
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
	.match-add {
		margin-left: auto;
		font-size: 0.875rem;
		color: var(--color-text-muted);
	}
	.match:hover .match-add {
		color: var(--color-text);
	}
	.people li {
		list-style: none;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin: 0;
		padding: var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--color-border);
	}
	.people li > :first-child {
		flex: 1;
	}
	.people li.out {
		color: var(--color-text-muted);
	}
</style>

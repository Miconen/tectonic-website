<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { formatPoints, formatRankText, getRankIconUrl, getTierForPoints } from '#lib/format/points.ts';
	import { formatDateTime } from '#lib/format/time.ts';
	import type { GuildRankResponse } from '#lib/api/types.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Req = PageData['pending'][number];
	type Member = Req['members'][number];

	/** The request whose denial is waiting for its second click. */
	let confirmDeny = $state<number | null>(null);
	let pending = $state(false);
	/** The screenshot shown full size. */
	let zoomed = $state<string | null>(null);
	let dialog = $state<HTMLDialogElement>();

	$effect(() => {
		if (zoomed) dialog?.showModal();
		else dialog?.close();
	});

	const submit = () => {
		pending = true;
		return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			pending = false;
			confirmDeny = null;
		};
	};

	/** The request a failed approve or deny was for. */
	let formId = $derived(form && 'id' in form ? Number(form.id) : null);

	let done = $derived.by(() => {
		const p = page.url.searchParams;
		if (p.has('approved')) return 'approved';
		if (p.has('denied')) return 'denied';
		return null;
	});

	const kindLabel: Record<string, string> = {
		pb: 'PB',
		split: 'Split',
		ca: 'CA',
		achievement: 'Achievement'
	};

	const statusLabel: Record<string, string> = {
		approved: 'Approved',
		denied: 'Denied',
		cancelled: 'Cancelled'
	};

	// Only the fields the formatters read; the server sends no role IDs.
	let ranks = $derived(data.ranks as unknown as GuildRankResponse[]);

	function rankOf(points: number) {
		const r = getTierForPoints(points, ranks);
		return r ? { name: formatRankText(r.name), icon: getRankIconUrl(r.icon) } : null;
	}

	function ago(iso: string): string {
		const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
		if (mins < 1) return 'just now';
		if (mins < 60) return `${mins} min ago`;
		const h = Math.floor(mins / 60);
		if (h < 24) return `${h} h ago`;
		return `${Math.floor(h / 24)} d ago`;
	}

	const who = (m: Member) => m.name ?? m.id;

	/** What approving a PB gives, from where it would rank now. */
	function pbNote(r: Req): string | null {
		const p = r.preview;
		if (!p) return null;
		if (p.position === 1) return `Takes #1: clan PB, +${formatPoints(r.points)} each`;
		if (p.position == null) return 'Not a new PB for this member';
		return p.onBoard ? `Would be #${p.position}, no points` : `Would be #${p.position}, off the board`;
	}

	/** Points and rank before and after: pending from the request, resolved from what it gave. */
	function change(r: Req, m: Member) {
		if (r.status === 'pending') {
			if (m.points == null) return null;
			const gets = m.awarded && !(r.kind === 'pb' && r.preview?.position !== 1);
			return gets ? { from: m.points, to: m.points + r.points } : null;
		}
		return m.given ? { from: m.given.total - m.given.points, to: m.given.total } : null;
	}
</script>

<svelte:head>
	<title>Requests — Admin — Tectonic</title>
</svelte:head>

{#snippet points(from: number, to: number)}
	{@const a = rankOf(from)}
	{@const b = rankOf(to)}
	<span class="pts small">
		{#if a?.icon}<img class="icon" src={a.icon} alt={a.name} title={a.name} />{/if}
		{formatPoints(from)}
		<span class="muted">→</span>
		{#if b?.icon}<img class="icon" src={b.icon} alt={b.name} title={b.name} />{/if}
		<strong>{formatPoints(to)}</strong>
		{#if b && b.name !== a?.name}<span class="up">{b.name}</span>{/if}
	</span>
{/snippet}

{#snippet body(r: Req)}
	<div class="body">
		<div class="info stack-sm">
			{#if r.kind === 'pb' && r.status === 'pending'}
				{@const note = pbNote(r)}
				{#if note}<p class={['small', 'note', { top: r.preview?.position === 1 }]}>{note}</p>{/if}
			{/if}
			{#if r.status === 'approved' && r.kind === 'pb' && r.outcome}
				<p class="small note">
					{r.outcome.position == null ? 'Saved, not a new PB' : `Saved at #${r.outcome.position}`}
				</p>
			{/if}

			<ul class="members">
				{#each r.members as m (m.id)}
					{@const c = change(r, m)}
					<li>
						<span class="name">{who(m)}</span>
						{#if c}
							{@render points(c.from, c.to)}
						{:else if r.kind === 'split' && !m.submitter}
							<span class="small muted">tagged</span>
						{:else if m.points == null}
							<span class="small muted">left the server</span>
						{/if}
					</li>
				{/each}
			</ul>

			{#if r.status !== 'pending'}
				<p class="small muted resolved">
					{#if r.status === 'cancelled'}
						Cancelled: a member on it left the server
					{:else}
						{statusLabel[r.status]}{#if r.resolvedBy}{' '}by {r.resolvedBy}{/if}
					{/if}
					{#if r.resolvedAt}
						· <time datetime={r.resolvedAt}>{formatDateTime(r.resolvedAt)}</time>
					{/if}
					{#if r.denyReason}<br />“{r.denyReason}”{/if}
				</p>
			{/if}
		</div>

		{#if r.screenshot}
			<button type="button" class="shot" onclick={() => (zoomed = r.screenshot)} aria-label="Show the screenshot full size">
				<img src={r.screenshot} alt="Screenshot for request {r.id}" loading="lazy" />
			</button>
		{:else}
			<div class="shot missing small muted">No screenshot</div>
		{/if}
	</div>
{/snippet}

{#snippet title(r: Req)}
	<span class="badge kind">{kindLabel[r.kind] ?? r.kind}</span>
	<strong class="what">{r.what}</strong>
	{#if r.value}<span class="mono">{r.value}</span>{/if}
{/snippet}

<section class="stack-lg">
	<h1 class="display">Requests <span class="count muted">{data.pending.length}</span></h1>

	{#if done}
		<p class="notice notice-ok" role="status">Request {done}. Discord updates on its own.</p>
	{/if}
	{#if form?.message && !data.pending.some((r) => r.id === formId)}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{/if}

	{#if data.pending.length === 0}
		<p class="muted">Nothing waiting.</p>
	{:else}
		<div class="queue">
			{#each data.pending as r (r.id)}
				<article class="card req stack">
					<div class="head">
						{@render title(r)}
						<span class="meta small muted">
							<time datetime={r.createdAt} title={formatDateTime(r.createdAt)}>{ago(r.createdAt)}</time>
							{#if r.message}· <a href={r.message} target="_blank" rel="noopener noreferrer">Discord ↗</a>{/if}
						</span>
					</div>

					{@render body(r)}

					{#if form?.message && formId === r.id}
						<p class="notice notice-error small" role="alert">{form.message}</p>
					{/if}

					<form method="POST" class="actions" use:enhance={submit}>
						<input type="hidden" name="request_id" value={r.id} />
						{#if confirmDeny === r.id}
							<input class="reason" name="reason" maxlength="500" placeholder="Reason (shown to the member)" aria-label="Reason" />
							<button type="button" class="btn" onclick={() => (confirmDeny = null)}>Keep</button>
							<button type="submit" class="btn danger" formaction="?/deny" disabled={pending}>Deny request</button>
						{:else}
							<button type="submit" class="btn primary" formaction="?/approve" disabled={pending}>Approve</button>
							<button type="button" class="btn" onclick={() => (confirmDeny = r.id)}>Deny</button>
						{/if}
					</form>
				</article>
			{/each}
		</div>
	{/if}

	{#if data.recent.length > 0}
		<section class="stack-sm">
			<h2 class="tiny muted">Recently resolved</h2>
			<div class="recent">
				{#each data.recent as r (r.id)}
					<details>
						<summary class="row small">
							<span class="chev" aria-hidden="true">›</span>
							<span class="head">{@render title(r)}</span>
							<span class="muted who">{r.members.map(who).join(', ')}</span>
							<span class={['status', r.status]}>{statusLabel[r.status] ?? r.status}</span>
							<span class="muted">
								{#if r.resolvedAt}
									<time datetime={r.resolvedAt} title={formatDateTime(r.resolvedAt)}>{ago(r.resolvedAt)}</time>
								{/if}
							</span>
						</summary>
						<div class="open">
							{@render body(r)}
							{#if r.message}
								<a class="small" href={r.message} target="_blank" rel="noopener noreferrer">Discord ↗</a>
							{/if}
						</div>
					</details>
				{/each}
			</div>
		</section>
	{/if}
</section>

<dialog bind:this={dialog} class="zoom" onclose={() => (zoomed = null)}>
	{#if zoomed}
		<button type="button" class="zoom-close" onclick={() => (zoomed = null)} aria-label="Close">
			<img src={zoomed} alt="Screenshot, full size" />
		</button>
	{/if}
</dialog>

<style>
	.count {
		font-size: 0.6em;
		vertical-align: middle;
	}
	.queue {
		display: grid;
		gap: var(--space-4);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2);
		margin: 0;
	}
	.meta {
		margin-left: auto;
	}
	.kind {
		text-transform: uppercase;
		font-size: 0.6875rem;
		letter-spacing: 0.05em;
	}

	/* Members on the left, the screenshot on the right at a readable size. */
	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 420px);
		gap: var(--space-5);
		align-items: start;
	}
	@media (max-width: 760px) {
		.body {
			grid-template-columns: 1fr;
		}
	}
	.note {
		margin: 0;
		color: var(--color-text-muted);
	}
	.note.top {
		color: var(--color-accent-text);
	}
	.members {
		list-style: none;
		margin: 0;
		padding: 0;
		max-width: 30rem;
	}
	.members li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-1) 0;
		border-bottom: 1px solid var(--color-border);
		list-style: none;
	}
	.members li:last-child {
		border-bottom: 0;
	}
	.pts {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		white-space: nowrap;
	}
	.icon {
		width: 16px;
		height: 16px;
		object-fit: contain;
	}
	.up {
		color: var(--color-success);
	}
	.resolved {
		margin: 0;
	}

	.shot {
		display: block;
		width: 100%;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		overflow: hidden;
		background: var(--color-surface-2);
		cursor: zoom-in;
	}
	.shot img {
		display: block;
		width: 100%;
		max-height: 320px;
		object-fit: contain;
	}
	.shot.missing {
		display: grid;
		place-items: center;
		height: 100px;
		cursor: default;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin: 0;
	}
	.reason {
		flex: 1 1 14rem;
		max-width: 30rem;
		margin: 0;
	}
	.btn {
		width: auto;
		margin: 0;
		padding: var(--space-1) var(--space-3);
		font-size: 0.875rem;
		background: transparent;
		color: var(--color-text);
		border: 1px solid var(--color-border);
	}
	.btn.primary {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-contrast);
	}
	.btn.danger {
		background: var(--color-danger);
		border-color: var(--color-danger);
		color: #fff;
	}

	.recent details {
		border-bottom: 1px solid var(--color-border);
	}
	.recent summary.row {
		display: grid;
		grid-template-columns: 1rem minmax(12rem, 2fr) minmax(0, 2fr) 7rem 6rem;
		gap: var(--space-3);
		align-items: baseline;
		padding: var(--space-2);
		cursor: pointer;
		list-style: none;
	}
	.recent summary::-webkit-details-marker {
		display: none;
	}
	.recent summary::after {
		content: none;
	}
	.recent summary,
	.recent details[open] > summary {
		background: transparent;
		margin: 0;
	}
	.recent summary:hover {
		background: var(--color-surface);
	}
	.chev {
		display: inline-block;
		font-size: 1.25rem;
		line-height: 1;
		color: var(--color-text-muted);
		transition: transform 120ms ease;
	}
	.recent details[open] .chev {
		transform: rotate(90deg);
	}
	.recent .who {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.recent .open {
		padding: var(--space-2) var(--space-2) var(--space-4);
		display: grid;
		gap: var(--space-2);
	}
	.status.approved {
		color: var(--color-success);
	}
	.status.denied,
	.status.cancelled {
		color: var(--color-text-muted);
	}

	.zoom {
		max-width: min(95vw, 1400px);
		max-height: 95vh;
		padding: 0;
		border: 0;
		background: transparent;
	}
	.zoom::backdrop {
		background: rgb(0 0 0 / 0.8);
	}
	.zoom-close {
		display: block;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		cursor: zoom-out;
	}
	.zoom-close img {
		display: block;
		max-width: min(95vw, 1400px);
		max-height: 95vh;
		object-fit: contain;
	}
</style>

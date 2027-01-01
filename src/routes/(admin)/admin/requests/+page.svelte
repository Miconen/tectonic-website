<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { formatPoints, formatRankText, getRankIconUrl, getTierForPoints } from '#lib/format/points.ts';
	import { formatDateTime } from '#lib/format/time.ts';
	import type { GuildRankResponse } from '#lib/api/types.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Req = PageData['pending'][number];

	/** The request whose denial is waiting for its second click. */
	let confirmDeny = $state<number | null>(null);
	let pending = $state(false);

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
		if (p.has('approved')) return { id: p.get('approved'), verb: 'approved' };
		if (p.has('denied')) return { id: p.get('denied'), verb: 'denied' };
		return null;
	});

	const kindLabel: Record<string, string> = {
		pb: 'PB',
		split: 'Split',
		ca: 'CA',
		achievement: 'Achievement'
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

	const who = (m: Req['members'][number]) => m.name ?? m.id;

	/** What approving a PB gives, from where it would rank now. */
	function pbNote(r: Req): string | null {
		const p = r.preview;
		if (!p) return null;
		if (p.position === 1) return `Takes #1: clan PB, +${formatPoints(r.points)} each`;
		if (p.position == null) return 'Not a new PB for this member';
		return p.onBoard ? `Would be #${p.position}, no points` : `Would be #${p.position}, off the board`;
	}

	const statusLabel: Record<string, string> = {
		approved: 'Approved',
		denied: 'Denied',
		cancelled: 'Cancelled'
	};
</script>

<svelte:head>
	<title>Requests — Admin — Tectonic</title>
</svelte:head>

<section class="stack-lg">
	<h1 class="display">Requests <span class="count muted">{data.pending.length}</span></h1>

	{#if done}
		<p class="notice notice-ok" role="status">Request {done.verb}. Discord updates on its own.</p>
	{/if}
	{#if form?.message && !data.pending.some((r) => r.id === formId)}
		<p class="notice notice-error" role="alert">{form.message}</p>
	{/if}

	{#if data.pending.length === 0}
		<p class="muted">Nothing waiting.</p>
	{:else}
		<div class="queue">
			{#each data.pending as r (r.id)}
				<article class="card req">
					{#if r.screenshot}
						<a class="shot" href={r.screenshot} target="_blank" rel="noopener noreferrer">
							<img src={r.screenshot} alt="Screenshot for request {r.id}" loading="lazy" />
						</a>
					{:else}
						<div class="shot missing small muted">No screenshot</div>
					{/if}

					<div class="body stack-sm">
						<header class="head">
							<span class="badge kind">{kindLabel[r.kind] ?? r.kind}</span>
							<strong class="what">{r.what}</strong>
							{#if r.value}<span class="mono">{r.value}</span>{/if}
							<span class="meta small muted">
								<time datetime={r.createdAt} title={formatDateTime(r.createdAt)}>{ago(r.createdAt)}</time>
								{#if r.message}· <a href={r.message} target="_blank" rel="noopener noreferrer">Discord ↗</a>{/if}
							</span>
						</header>

						{#if r.kind === 'pb'}
							{@const note = pbNote(r)}
							{#if note}<p class="small note" class:top={r.preview?.position === 1}>{note}</p>{/if}
						{/if}

						<ul class="members">
							{#each r.members as m (m.id)}
								{@const gives = m.awarded && m.points != null && !(r.kind === 'pb' && r.preview?.position !== 1)}
								{@const now = m.points != null ? rankOf(m.points) : null}
								{@const after = gives && m.points != null ? rankOf(m.points + r.points) : null}
								<li>
									<span class="name">{who(m)}</span>
									{#if m.points == null}
										<span class="small muted">left the server</span>
									{:else}
										<span class="pts small">
											{#if now?.icon}<img class="icon" src={now.icon} alt={now.name} title={now.name} />{/if}
											{formatPoints(m.points)}
											{#if gives}
												→ {#if after?.icon}<img class="icon" src={after.icon} alt={after.name} title={after.name} />{/if}
												<strong>{formatPoints(m.points + r.points)}</strong>
												{#if after && after.name !== now?.name}<span class="up">{after.name}</span>{/if}
											{:else if r.kind === 'split' && !m.submitter}
												<span class="muted">tagged</span>
											{/if}
										</span>
									{/if}
								</li>
							{/each}
						</ul>

						{#if form?.message && formId === r.id}
							<p class="notice notice-error small" role="alert">{form.message}</p>
						{/if}

						<form method="POST" class="actions" use:enhance={submit}>
							<input type="hidden" name="request_id" value={r.id} />
							{#if confirmDeny === r.id}
								<input
									class="reason"
									name="reason"
									maxlength="500"
									placeholder="Reason (shown to the member)"
									aria-label="Reason"
								/>
								<button type="button" class="btn" onclick={() => (confirmDeny = null)}>Keep</button>
								<button type="submit" class="btn danger" formaction="?/deny" disabled={pending}>Deny request</button>
							{:else}
								<button type="submit" class="btn primary" formaction="?/approve" disabled={pending}>Approve</button>
								<button type="button" class="btn" onclick={() => (confirmDeny = r.id)}>Deny</button>
							{/if}
						</form>
					</div>
				</article>
			{/each}
		</div>
	{/if}

	{#if data.recent.length > 0}
		<section class="stack-sm">
			<h2 class="tiny muted">Recently resolved</h2>
			<table class="recent small">
				<tbody>
					{#each data.recent as r (r.id)}
						<tr>
							<td><span class="badge kind">{kindLabel[r.kind] ?? r.kind}</span></td>
							<td>
								{r.what}
								{#if r.value}<span class="mono">{r.value}</span>{/if}
								<span class="muted">· {r.members.map(who).join(', ')}</span>
							</td>
							<td class="status {r.status}">
								{statusLabel[r.status] ?? r.status}
								{#if r.status === 'approved' && r.outcome}
									{#if r.kind === 'pb'}
										<span class="muted">
											{r.outcome.position == null ? 'not a new PB' : `#${r.outcome.position}`}
										</span>
									{/if}
									{#if r.outcome.given.length}
										<span class="muted">+{formatPoints(r.outcome.given[0].given)} × {r.outcome.given.length}</span>
									{/if}
								{/if}
								{#if r.denyReason}<span class="muted">“{r.denyReason}”</span>{/if}
							</td>
							<td class="muted">
								{r.status === 'cancelled' ? 'member left' : (r.resolvedBy ?? '')}
							</td>
							<td class="muted">
								{#if r.resolvedAt}
									<time datetime={r.resolvedAt} title={formatDateTime(r.resolvedAt)}>{ago(r.resolvedAt)}</time>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</section>

<style>
	.count {
		font-size: 0.6em;
		vertical-align: middle;
	}
	.queue {
		display: grid;
		gap: var(--space-4);
	}
	.req {
		display: grid;
		grid-template-columns: 220px 1fr;
		gap: var(--space-4);
		align-items: start;
	}
	@media (max-width: 640px) {
		.req {
			grid-template-columns: 1fr;
		}
	}
	.shot {
		display: block;
		border-radius: var(--radius);
		overflow: hidden;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
	}
	.shot img {
		display: block;
		width: 100%;
		max-height: 260px;
		object-fit: contain;
	}
	.shot.missing {
		display: grid;
		place-items: center;
		height: 120px;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2);
	}
	.meta {
		margin-left: auto;
	}
	.kind {
		text-transform: uppercase;
		font-size: 0.6875rem;
		letter-spacing: 0.05em;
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
	}
	.members li {
		display: flex;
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
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin: 0;
	}
	.reason {
		flex: 1 1 14rem;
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
	.recent {
		width: 100%;
	}
	.recent td {
		padding: var(--space-1) var(--space-2);
		vertical-align: baseline;
	}
	.status.approved {
		color: var(--color-success);
	}
	.status.denied,
	.status.cancelled {
		color: var(--color-text-muted);
	}
</style>

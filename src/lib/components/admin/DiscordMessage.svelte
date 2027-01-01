<script lang="ts">
	/**
	 * Shows message text roughly as Discord renders it: **bold**, custom
	 * emoji, `-#` subtext and backslash escapes. Enough for the website's own
	 * posts, not a full markdown renderer.
	 */
	interface Props {
		content: string;
		author?: string;
	}
	let { content, author = 'Tectonic' }: Props = $props();

	type Part = { kind: 'text' | 'bold'; text: string } | { kind: 'emoji'; id: string; name: string; animated: boolean };

	function parse(line: string): Part[] {
		const parts: Part[] = [];
		let bold = false;
		let text = '';
		const flush = () => {
			if (text) parts.push({ kind: bold ? 'bold' : 'text', text });
			text = '';
		};
		for (let i = 0; i < line.length; i++) {
			const c = line[i];
			if (c === '\\' && i + 1 < line.length) {
				text += line[++i];
			} else if (c === '*' && line[i + 1] === '*') {
				flush();
				bold = !bold;
				i++;
			} else if (c === '<') {
				const m = /^<(a?):(\w+):(\d+)>/.exec(line.slice(i));
				if (m) {
					flush();
					parts.push({ kind: 'emoji', animated: m[1] === 'a', name: m[2], id: m[3] });
					i += m[0].length - 1;
				} else text += c;
			} else text += c;
		}
		flush();
		return parts;
	}

	let lines = $derived(
		content.split('\n').map((l) => (l.startsWith('-# ') ? { sub: true, parts: parse(l.slice(3)) } : { sub: false, parts: parse(l) }))
	);
</script>

<div class="msg">
	<div class="avatar" aria-hidden="true">T</div>
	<div class="body">
		<div class="author">{author} <span class="bot">APP</span></div>
		{#each lines as line, i (i)}
			<div class={['line', { sub: line.sub }]}>
				{#each line.parts as p, j (j)}
					{#if p.kind === 'emoji'}
						<img class="emoji" src="https://cdn.discordapp.com/emojis/{p.id}.{p.animated ? 'gif' : 'png'}" alt=":{p.name}:" title=":{p.name}:" />
					{:else if p.kind === 'bold'}
						<strong>{p.text}</strong>
					{:else}
						{p.text}
					{/if}
				{/each}
				{#if line.parts.length === 0}&nbsp;{/if}
			</div>
		{/each}
	</div>
</div>

<style>
	/* Discord's own dark theme, whatever the site theme is. */
	.msg {
		display: flex;
		gap: 0.875rem;
		padding: 0.75rem 1rem;
		background: #313338;
		color: #dbdee1;
		border-radius: var(--radius);
		font-family: 'gg sans', 'Noto Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif;
		font-size: 0.9375rem;
		line-height: 1.375;
	}
	.avatar {
		flex: none;
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: #dc2626;
		color: #fff;
		font-weight: 700;
	}
	.body {
		min-width: 0;
	}
	.author {
		color: #f2f3f5;
		font-weight: 600;
	}
	.bot {
		margin-left: 0.25rem;
		padding: 0 0.275rem;
		border-radius: 3px;
		background: #5865f2;
		color: #fff;
		font-size: 0.625rem;
		font-weight: 600;
		vertical-align: 0.1em;
	}
	.line {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.line strong {
		color: #f2f3f5;
	}
	.sub {
		color: #949ba4;
		font-size: 0.8125rem;
	}
	.emoji {
		width: 1.375em;
		height: 1.375em;
		object-fit: contain;
		vertical-align: -0.3em;
	}
</style>

export function formatBossName(displayName: string, category: string): string {
	if (!category) return displayName;
	
	const d = displayName.toLowerCase();
	const c = category.toLowerCase();
	
	// If the display name already contains the category (e.g. "Zulrah" in "Zulrah")
	// or the category contains the display name, don't combine them.
	if (d.includes(c) || c.includes(d)) {
		return displayName;
	}
	
	// For bosses that are missing context in their display name (like "Solo", "Challenge Mode")
	return `${category} ${displayName}`;
}

export function formatBossNameParts(displayName: string, category: string): { categoryText: string | null, bossText: string } {
	if (!category) return { categoryText: null, bossText: displayName };
	
	const d = displayName.toLowerCase();
	const c = category.toLowerCase();
	
	if (d.includes(c) || c.includes(d)) {
		return { categoryText: null, bossText: displayName };
	}
	
	return { categoryText: category, bossText: displayName };
}

/** The exact team size a boss takes (solo is one), or null when any number goes (ToA, Sepulchre). */
export function teamSize(boss: { solo: boolean; team_size?: number | null }): number | null {
	if (boss.solo) return 1;
	return boss.team_size ?? null;
}

const SIZE_WORDS = ['', 'Solo', 'Duo', 'Trio'];
/** 1 Solo, 2 Duo, 3 Trio, then 4-man, 5-man. */
export function sizeWord(n: number): string {
	return SIZE_WORDS[n] ?? `${n}-man`;
}

interface PickableBoss {
	name: string;
	display_name: string;
	category: string;
	solo: boolean;
	team_size?: number | null;
}

/**
 * One line in a boss picker: a single boss, or a raid whose boards differ only
 * by team size (tob_1…tob_5), picked once and then sized. Sizes are lowest first.
 */
export interface BossChoice<B extends PickableBoss> {
	key: string;
	/** The name with its raid or category, for lines under another heading. */
	label: string;
	/** The name alone, for lines under their own category's heading. */
	short: string;
	category: string;
	sizes: B[];
}

/** Groups bosses named `<base>_<n>`, whose team size is n, into one choice per base. */
export function bossChoices<B extends PickableBoss>(bosses: B[]): BossChoice<B>[] {
	const out: BossChoice<B>[] = [];
	const byBase = new Map<string, BossChoice<B>>();
	for (const b of bosses) {
		const m = /^(.+)_(\d+)$/.exec(b.name);
		const sized = m && !b.solo && b.team_size === Number(m[2]);
		const solo1 = m && b.solo && m[2] === '1';
		if (!(sized || solo1)) {
			const short = b.display_name;
			const withCategory =
				!b.category || short.toLowerCase().includes(b.category.toLowerCase()) || b.category.toLowerCase().includes(short.toLowerCase())
					? short
					: `${b.category}: ${short}`;
			out.push({ key: b.name, label: withCategory, short, category: b.category, sizes: [b] });
			continue;
		}
		const base = m![1];
		let c = byBase.get(base);
		if (!c) {
			// "Solo"/"Duo" names take their raid's name from the category; "Yama (Duo)" drops the size.
			const label = /^(solo|duo|trio|\d+-man)$/i.test(b.display_name)
				? b.category
				: b.display_name.replace(/\s*\([^)]*\)\s*$/, '');
			c = { key: `sized:${base}`, label, short: label, category: b.category, sizes: [] };
			byBase.set(base, c);
			out.push(c);
		}
		c.sizes.push(b);
	}
	for (const c of out) c.sizes.sort((a, b) => (teamSize(a) ?? 0) - (teamSize(b) ?? 0));
	return out;
}

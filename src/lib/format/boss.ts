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
	/** Every board behind this line; for a sized raid, lowest size first. */
	sizes: B[];
	/**
	 * For a raid split by level and solo/team instead of size (ToA): its levels,
	 * lowest first. The member count picks the solo or team board.
	 */
	levels?: { level: number; solo?: B; team?: B }[];
}

/** Groups bosses named `<base>_<n>`, whose team size is n, into one choice per base. */
export function bossChoices<B extends PickableBoss>(bosses: B[]): BossChoice<B>[] {
	const out: BossChoice<B>[] = [];
	const byBase = new Map<string, BossChoice<B>>();
	const byLevelBase = new Map<string, BossChoice<B>>();
	for (const b of bosses) {
		// toa_solo_300 / toa_team_300: one line, then a level; members decide solo or team.
		const lv = /^(.+)_(solo|team)_(\d+)$/.exec(b.name);
		if (lv) {
			let c = byLevelBase.get(lv[1]);
			if (!c) {
				c = { key: `level:${lv[1]}`, label: b.category, short: b.category, category: b.category, sizes: [], levels: [] };
				byLevelBase.set(lv[1], c);
				out.push(c);
			}
			c.sizes.push(b);
			const level = Number(lv[3]);
			let entry = c.levels!.find((l) => l.level === level);
			if (!entry) c.levels!.push((entry = { level }));
			entry[lv[2] as 'solo' | 'team'] = b;
			continue;
		}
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
	for (const c of out) {
		if (c.levels) c.levels.sort((a, b) => a.level - b.level);
		else c.sizes.sort((a, b) => (teamSize(a) ?? 0) - (teamSize(b) ?? 0));
	}
	return out;
}

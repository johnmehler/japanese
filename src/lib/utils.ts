export function shuffle<T>(arr: T[]): T[] {
	const copy = [...arr];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

export function localDateString(offsetDays = 0): string {
	const d = new Date(Date.now() + offsetDays * 86400000);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nextStudyStreak(lastStudyDate: string | null, streakDays: number): { lastStudyDate: string; streakDays: number } | null {
	const today = localDateString(0);
	if (lastStudyDate === today) return null;
	return { lastStudyDate: today, streakDays: lastStudyDate === localDateString(-1) ? streakDays + 1 : 1 };
}

export function readLocalJson<T>(key: string): T | null {
	if (typeof localStorage === 'undefined') return null;
	try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; }
	catch { return null; }
}

export function writeLocalJson(key: string, value: unknown): void {
	if (typeof localStorage === 'undefined') return;
	try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore quota */ }
}

export const asciiBar = (filled: number, total = 10): string =>
	'█'.repeat(Math.max(0, Math.min(total, filled))) + '░'.repeat(Math.max(0, total - filled));

export const escapeHtml = (s: string): string =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const formatInline = (text: string): string =>
	escapeHtml(text)
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');

export function splitMessageLines(text: string, jpMaxLen = 24): { html: string; isJp: boolean }[] {
	return text.replace(/\n{2,}/g, '\n').trim().split('\n').map((l) => l.trim()).filter(Boolean).map((line) => ({
		html: formatInline(line),
		isJp: /^[\u3040-\u30ff\u4e00-\u9fafー\s「」『』・、。？！]+$/.test(line) && line.length <= jpMaxLen
	}));
}

export function parseCodeSegments(content: string): { type: 'text' | 'code'; content: string }[] {
	const parts: { type: 'text' | 'code'; content: string }[] = [];
	let last = 0;
	for (const m of content.matchAll(/```(?:\w+)?\n?([\s\S]*?)```/g)) {
		const idx = m.index ?? 0;
		if (idx > last) parts.push({ type: 'text', content: content.slice(last, idx) });
		parts.push({ type: 'code', content: m[1].trimEnd() });
		last = idx + m[0].length;
	}
	if (last < content.length) parts.push({ type: 'text', content: content.slice(last) });
	return parts;
}

export function extractJapanesePhrase(text: string): string | null {
	const matches = text.match(/[\u3040-\u30ff\u4e00-\u9fafー「」。、？！]+/g);
	if (!matches) return null;
	const joined = matches.filter((m) => m.length >= 2).slice(0, 6).join('、');
	return joined.length >= 2 ? joined : null;
}

export function stripStreamingTags(text: string, tags: string[]): string {
	const group = tags.join('|');
	return text
		.replace(new RegExp(`<(?:${group})>[\\s\\S]*?<\\/(?:${group})>`, 'g'), '')
		.replace(new RegExp(`<(?:${group})[\\s\\S]*$`), '')
		.trim();
}

export function extractXmlJson<T>(raw: string, tag: string): { cleanText: string; data: T | null } {
	let data: T | null = null;
	const cleanText = raw
		.replace(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'g'), (_, inner: string) => {
			try { data = JSON.parse(inner.trim()) as T; } catch { /* ignore */ }
			return '';
		})
		.trim();
	return { cleanText, data };
}

export interface ParsedMistake { label: string; expected: string; wrongInput: string; }

export function extractMistakesAndTag<T>(raw: string, tag: string): { clean: string; data: T | null; mistakes: ParsedMistake[] } {
	const mistakes: ParsedMistake[] = [];
	const step1 = raw.replace(/<mistake>([\s\S]*?)<\/mistake>/g, (_, inner: string) => {
		try {
			const p = JSON.parse(inner.trim());
			if (typeof p.label === 'string' && typeof p.expected === 'string') {
				mistakes.push({ label: p.label.trim(), expected: p.expected.trim(), wrongInput: typeof p.wrongInput === 'string' ? p.wrongInput.trim() : '' });
			}
		} catch { /* ignore */ }
		return '';
	});
	const { cleanText, data } = extractXmlJson<T>(step1, tag);
	return { clean: cleanText, data, mistakes };
}

const KANA_ALIASES: Record<string, string[]> = {
	shi: ['si'], chi: ['ti'], tsu: ['tu'], fu: ['hu'], wo: ['o'], n: ['nn'], ji: ['zi', 'di'], zu: ['du', 'dzu'],
	sha: ['sya'], shu: ['syu'], sho: ['syo'], cha: ['tya', 'cya'], chu: ['tyu', 'cyu'], cho: ['tyo', 'cyo'],
	ja: ['zya', 'jya'], ju: ['zyu', 'jyu'], jo: ['zyo', 'jyo']
};

export function acceptKanaRomaji(typed: string, expected: string, extraAccepted: string[] = []): boolean {
	const clean = typed.trim().toLowerCase();
	if (!clean) return false;
	return clean === expected.toLowerCase()
		|| extraAccepted.some((a) => a.toLowerCase() === clean)
		|| (KANA_ALIASES[expected.toLowerCase()]?.includes(clean) ?? false);
}

export function isButtonFocused(e: KeyboardEvent): boolean {
	const t = e.target as HTMLElement | null;
	return t?.tagName === 'BUTTON' || t?.tagName === 'A';
}

export async function streamPostText(
	url: string,
	body: unknown,
	onDelta: (fullText: string) => void,
	signal?: AbortSignal
): Promise<string> {
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		signal
	});
	if (!res.ok || !res.body) {
		const errJson = await res.json().catch(() => null);
		throw new Error(errJson?.error || `HTTP ${res.status}`);
	}
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let full = '';
	while (true) {
		const { value, done } = await reader.read();
		if (done) break;
		if (signal?.aborted) return full;
		full += decoder.decode(value, { stream: true });
		onDelta(full);
	}
	full += decoder.decode();
	onDelta(full);
	return full;
}

export const formatClock = (sec: number): string =>
	`${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

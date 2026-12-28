export type InputMode = 'en' | 'hiragana' | 'katakana';

const parsePairs = (s: string): Record<string, string> =>
	Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split(':') as [string, string]));

const HIRAGANA_MAP: Record<string, string> = parsePairs(`
	a:あ i:い u:う e:え o:お
	ka:か ki:き ku:く ke:け ko:こ kya:きゃ kyu:きゅ kyo:きょ
	ga:が gi:ぎ gu:ぐ ge:げ go:ご gya:ぎゃ gyu:ぎゅ gyo:ぎょ
	sa:さ shi:し si:し su:す se:せ so:そ sha:しゃ shu:しゅ sho:しょ sya:しゃ syu:しゅ syo:しょ she:しぇ
	za:ざ ji:じ zi:じ zu:ず ze:ぜ zo:ぞ ja:じゃ ju:じゅ jo:じょ jya:じゃ jyu:じゅ jyo:じょ zya:じゃ zyu:じゅ zyo:じょ je:じぇ
	ta:た chi:ち ti:ち tsu:つ tu:つ te:て to:と cha:ちゃ chu:ちゅ cho:ちょ tya:ちゃ tyu:ちゅ tyo:ちょ cya:ちゃ cyu:ちゅ cyo:ちょ che:ちぇ thi:てぃ tsa:つぁ tsi:つぃ tse:つぇ tso:つぉ
	da:だ di:ぢ du:づ de:で do:ど dya:ぢゃ dyu:ぢゅ dyo:ぢょ dhi:でぃ
	na:な ni:に nu:ぬ ne:ね no:の nya:にゃ nyu:にゅ nyo:にょ
	ha:は hi:ひ fu:ふ hu:ふ he:へ ho:ほ hya:ひゃ hyu:ひゅ hyo:ひょ fa:ふぁ fi:ふぃ fe:ふぇ fo:ふぉ
	ba:ば bi:び bu:ぶ be:べ bo:ぼ bya:びゃ byu:びゅ byo:びょ
	pa:ぱ pi:ぴ pu:ぷ pe:ぺ po:ぽ pya:ぴゃ pyu:ぴゅ pyo:ぴょ
	ma:ま mi:み mu:む me:め mo:も mya:みゃ myu:みゅ myo:みょ
	ya:や yu:ゆ yo:よ
	ra:ら ri:り ru:る re:れ ro:ろ rya:りゃ ryu:りゅ ryo:りょ
	wa:わ wi:うぃ we:うぇ wo:を va:ゔぁ vi:ゔぃ vu:ゔ ve:ゔぇ vo:ゔぉ
	xa:ぁ xi:ぃ xu:ぅ xe:ぇ xo:ぉ la:ぁ li:ぃ lu:ぅ le:ぇ lo:ぉ
	xya:ゃ xyu:ゅ xyo:ょ lya:ゃ lyu:ゅ lyo:ょ xtu:っ xtsu:っ ltu:っ ltsu:っ xwa:ゎ lwa:ゎ -:ー
`);

export const hiraganaToKatakana = (str: string): string =>
	str.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

export const katakanaToHiragana = (str: string): string =>
	str.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

const toTarget = (hira: string, mode: 'hiragana' | 'katakana') =>
	mode === 'katakana' ? hiraganaToKatakana(hira) : hira;

export function convertRomajiBuffer(buffer: string, mode: 'hiragana' | 'katakana'): string {
	const src = buffer.toLowerCase();
	let out = '';
	for (let i = 0; i < src.length; ) {
		const ch = src[i];
		const next = src[i + 1];
		if (ch === 'n') {
			if (next === 'n' || next === "'") { out += toTarget('ん', mode); i += 2; continue; }
			if (next !== undefined && !/[aiueoy]/.test(next)) { out += toTarget('ん', mode); i++; continue; }
		}
		if (next && /^[bcdfghjklmpqrstvwxyz]$/.test(ch) && (next === ch || (ch === 't' && src.slice(i + 1, i + 3) === 'ch'))) {
			out += toTarget('っ', mode);
			i++;
			continue;
		}
		let matched = false;
		for (let len = Math.min(4, src.length - i); len >= 1; len--) {
			const mapped = HIRAGANA_MAP[src.slice(i, i + len)];
			if (mapped) { out += toTarget(mapped, mode); i += len; matched = true; break; }
		}
		if (!matched) { out += buffer[i]; i++; }
	}
	return out;
}

export function applyKanaImeAtCursor(
	value: string,
	cursorPos: number,
	mode: InputMode
): { value: string; cursor: number } {
	if (mode === 'en') return { value, cursor: cursorPos };
	const before = value.slice(0, cursorPos);
	const after = value.slice(cursorPos);

	const nBoundary = before.match(/([nN])([\s.,!?。、・])$/);
	if (nBoundary) {
		const nextBefore = before.slice(0, -2) + toTarget('ん', mode) + nBoundary[2];
		return { value: nextBefore + after, cursor: nextBefore.length };
	}

	const match = before.match(/[a-zA-Z'-]+$/);
	if (!match) return { value, cursor: cursorPos };
	const converted = convertRomajiBuffer(match[0], mode);
	if (converted === match[0]) return { value, cursor: cursorPos };

	const nextBefore = before.slice(0, before.length - match[0].length) + converted;
	return { value: nextBefore + after, cursor: nextBefore.length };
}

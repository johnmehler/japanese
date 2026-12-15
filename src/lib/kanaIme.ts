export type InputMode = 'en' | 'hiragana' | 'katakana';

const HIRAGANA_MAP: Record<string, string> = {
	// Vowels
	a: 'あ',
	i: 'い',
	u: 'う',
	e: 'え',
	o: 'お',

	// K / G
	ka: 'か',
	ki: 'き',
	ku: 'く',
	ke: 'け',
	ko: 'こ',
	kya: 'きゃ',
	kyu: 'きゅ',
	kyo: 'きょ',
	ga: 'が',
	gi: 'ぎ',
	gu: 'ぐ',
	ge: 'げ',
	go: 'ご',
	gya: 'ぎゃ',
	gyu: 'ぎゅ',
	gyo: 'ぎょ',

	// S / Z
	sa: 'さ',
	shi: 'し',
	si: 'し',
	su: 'す',
	se: 'せ',
	so: 'そ',
	sha: 'しゃ',
	shu: 'しゅ',
	sho: 'しょ',
	sya: 'しゃ',
	syu: 'しゅ',
	syo: 'しょ',
	she: 'しぇ',
	za: 'ざ',
	ji: 'じ',
	zi: 'じ',
	zu: 'ず',
	ze: 'ぜ',
	zo: 'ぞ',
	ja: 'じゃ',
	ju: 'じゅ',
	jo: 'じょ',
	jya: 'じゃ',
	jyu: 'じゅ',
	jyo: 'じょ',
	zya: 'じゃ',
	zyu: 'じゅ',
	zyo: 'じょ',
	je: 'じぇ',

	// T / D
	ta: 'た',
	chi: 'ち',
	ti: 'ち',
	tsu: 'つ',
	tu: 'つ',
	te: 'て',
	to: 'と',
	cha: 'ちゃ',
	chu: 'ちゅ',
	cho: 'ちょ',
	tya: 'ちゃ',
	tyu: 'ちゅ',
	tyo: 'ちょ',
	cya: 'ちゃ',
	cyu: 'ちゅ',
	cyo: 'ちょ',
	che: 'ちぇ',
	thi: 'てぃ',
	tsa: 'つぁ',
	tsi: 'つぃ',
	tse: 'つぇ',
	tso: 'つぉ',
	da: 'だ',
	di: 'ぢ',
	du: 'づ',
	de: 'で',
	do: 'ど',
	dya: 'ぢゃ',
	dyu: 'ぢゅ',
	dyo: 'ぢょ',
	dhi: 'でぃ',

	// N
	na: 'な',
	ni: 'に',
	nu: 'ぬ',
	ne: 'ね',
	no: 'の',
	nya: 'にゃ',
	nyu: 'にゅ',
	nyo: 'にょ',

	// H / B / P / F
	ha: 'は',
	hi: 'ひ',
	fu: 'ふ',
	hu: 'ふ',
	he: 'へ',
	ho: 'ほ',
	hya: 'ひゃ',
	hyu: 'ひゅ',
	hyo: 'ひょ',
	fa: 'ふぁ',
	fi: 'ふぃ',
	fe: 'ふぇ',
	fo: 'ふぉ',
	ba: 'ば',
	bi: 'び',
	bu: 'ぶ',
	be: 'べ',
	bo: 'ぼ',
	bya: 'びゃ',
	byu: 'びゅ',
	byo: 'びょ',
	pa: 'ぱ',
	pi: 'ぴ',
	pu: 'ぷ',
	pe: 'ぺ',
	po: 'ぽ',
	pya: 'ぴゃ',
	pyu: 'ぴゅ',
	pyo: 'ぴょ',

	// M
	ma: 'ま',
	mi: 'み',
	mu: 'む',
	me: 'め',
	mo: 'も',
	mya: 'みゃ',
	myu: 'みゅ',
	myo: 'みょ',

	// Y
	ya: 'や',
	yu: 'ゆ',
	yo: 'よ',

	// R
	ra: 'ら',
	ri: 'り',
	ru: 'る',
	re: 'れ',
	ro: 'ろ',
	rya: 'りゃ',
	ryu: 'りゅ',
	ryo: 'りょ',

	// W / V
	wa: 'わ',
	wi: 'うぃ',
	we: 'うぇ',
	wo: 'を',
	va: 'ゔぁ',
	vi: 'ゔぃ',
	vu: 'ゔ',
	ve: 'ゔぇ',
	vo: 'ゔぉ',

	// Small kana (x / l prefix)
	xa: 'ぁ',
	xi: 'ぃ',
	xu: 'ぅ',
	xe: 'ぇ',
	xo: 'ぉ',
	la: 'ぁ',
	li: 'ぃ',
	lu: 'ぅ',
	le: 'ぇ',
	lo: 'ぉ',
	xya: 'ゃ',
	xyu: 'ゅ',
	xyo: 'ょ',
	lya: 'ゃ',
	lyu: 'ゅ',
	lyo: 'ょ',
	xtu: 'っ',
	xtsu: 'っ',
	ltu: 'っ',
	ltsu: 'っ',
	xwa: 'ゎ',
	lwa: 'ゎ',

	// Long vowel bar
	'-': 'ー'
};

const MAX_KEY_LEN = 4;

export function hiraganaToKatakana(str: string): string {
	let out = '';
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i);
		if (code >= 0x3041 && code <= 0x3096) {
			out += String.fromCharCode(code + 0x60);
		} else {
			out += str[i];
		}
	}
	return out;
}

function toTargetScript(hira: string, mode: 'hiragana' | 'katakana'): string {
	return mode === 'katakana' ? hiraganaToKatakana(hira) : hira;
}

function isConsonantForSokuon(ch: string): boolean {
	return /^[bcdfghjklmpqrstvwxyz]$/.test(ch);
}

/**
 * Pure deterministic Romaji → Hiragana/Katakana conversion of a trailing ASCII buffer.
 * No dictionary, no autocorrect, no suggestions.
 */
export function convertRomajiBuffer(buffer: string, mode: 'hiragana' | 'katakana'): string {
	const src = buffer.toLowerCase();
	let out = '';
	let i = 0;

	while (i < src.length) {
		const ch = src[i];

		// Handle moraic 'n'
		if (ch === 'n') {
			const next = src[i + 1];
			if (next === 'n' || next === "'") {
				out += toTargetScript('ん', mode);
				i += 2;
				continue;
			}
			// If followed by anything that cannot combine with 'n' (not a/i/u/e/o/y), emit ん
			if (next !== undefined && !/[aiueoy]/.test(next)) {
				out += toTargetScript('ん', mode);
				i += 1;
				continue;
			}
		}

		// Handle doubled consonant (sokuon: tt -> っt, kk -> っk, etc.) and 'tch' -> っch
		if (
			i + 1 < src.length &&
			isConsonantForSokuon(ch) &&
			(src[i + 1] === ch || (ch === 't' && src.slice(i + 1, i + 3) === 'ch'))
		) {
			out += toTargetScript('っ', mode);
			i += 1;
			continue;
		}

		// Longest match in HIRAGANA_MAP (up to 4 chars)
		let matched = false;
		const maxLen = Math.min(MAX_KEY_LEN, src.length - i);
		for (let len = maxLen; len >= 1; len--) {
			const sub = src.slice(i, i + len);
			const mapped = HIRAGANA_MAP[sub];
			if (mapped) {
				out += toTargetScript(mapped, mode);
				i += len;
				matched = true;
				break;
			}
		}

		if (!matched) {
			// Keep pending/unmatched char verbatim (preserving original case only if non-roman)
			out += buffer[i];
			i += 1;
		}
	}

	return out;
}

/**
 * Converts only the contiguous ASCII romaji/hyphen segment immediately preceding `cursorPos`.
 * Leaves all earlier text (e.g. English prose typed before switching to あ/ア) untouched.
 */
export function applyKanaImeAtCursor(
	value: string,
	cursorPos: number,
	mode: InputMode
): { value: string; cursor: number } {
	if (mode === 'en') {
		return { value, cursor: cursorPos };
	}

	const before = value.slice(0, cursorPos);
	const after = value.slice(cursorPos);

	// Convert a lone 'n' immediately followed by space or punctuation (e.g. "ほn " -> "ほん ")
	const trailingNBoundary = before.match(/([nN])([\s.,!?。、・])$/);
	if (trailingNBoundary) {
		const boundaryChar = trailingNBoundary[2];
		const nKana = toTargetScript('ん', mode);
		const nextBefore = before.slice(0, -2) + nKana + boundaryChar;
		return {
			value: nextBefore + after,
			cursor: nextBefore.length
		};
	}

	// Match only the trailing romaji/punctuation run right before the cursor
	const match = before.match(/[a-zA-Z'-]+$/);
	if (!match) {
		return { value, cursor: cursorPos };
	}

	const rawSegment = match[0];
	const converted = convertRomajiBuffer(rawSegment, mode);
	if (converted === rawSegment) {
		return { value, cursor: cursorPos };
	}

	const prefix = before.slice(0, before.length - rawSegment.length);
	const nextBefore = prefix + converted;
	return {
		value: nextBefore + after,
		cursor: nextBefore.length
	};
}

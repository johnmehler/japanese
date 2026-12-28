import { fetchDesktopTtsAudio, isDesktopApp, resolveApiUrl } from '$lib/desktop';

const MAX_CACHE = 250;
const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();
let activeAudio: HTMLAudioElement | null = null;
let playSeq = 0;

const trimTts = (text: string) => text.trim().slice(0, 160).trim();

function setCached(key: string, url: string) {
	if (cache.has(key)) cache.delete(key);
	cache.set(key, url);
	while (cache.size > MAX_CACHE) {
		const oldKey = cache.keys().next().value;
		if (oldKey === undefined) break;
		const oldUrl = cache.get(oldKey);
		cache.delete(oldKey);
		if (oldUrl) try { URL.revokeObjectURL(oldUrl); } catch { /* ignore */ }
	}
}

async function fetchTtsUrl(text: string): Promise<string | null> {
	const clean = trimTts(text);
	if (!clean) return null;
	if (cache.has(clean)) return cache.get(clean)!;
	if (inflight.has(clean)) return inflight.get(clean)!;

	const p = (async () => {
		try {
			if (isDesktopApp()) {
				const res = await fetchDesktopTtsAudio(clean);
				if (!res || !res.bytes.length) return null;
				const blob = new Blob([new Uint8Array(res.bytes)], { type: res.mime_type || 'audio/mpeg' });
				const url = URL.createObjectURL(blob);
				setCached(clean, url);
				return url;
			}

			const res = await fetch(resolveApiUrl(`/api/tts?v=3&text=${encodeURIComponent(clean)}`));
			if (!res.ok) return null;
			const blob = await res.blob();
			if (!blob.size) return null;
			const url = URL.createObjectURL(blob);
			setCached(clean, url);
			return url;
		} catch {
			return null;
		} finally {
			inflight.delete(clean);
		}
	})();
	inflight.set(clean, p);
	return p;
}

function stopActive() {
	if (activeAudio) { activeAudio.pause(); activeAudio.currentTime = 0; activeAudio = null; }
	if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
		try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
	}
}

function playUrl(url: string, rate: number) {
	try {
		stopActive();
		const audio = new Audio(url);
		audio.playbackRate = Math.max(0.5, Math.min(2, rate));
		activeAudio = audio;
		void audio.play().catch(() => {});
	} catch { /* ignore */ }
}

function browserFallback(text: string, rate: number) {
	if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
	try {
		const ja = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('ja'));
		window.speechSynthesis.cancel();
		const u = new SpeechSynthesisUtterance(text);
		u.lang = 'ja-JP';
		if (ja) u.voice = ja;
		u.rate = rate;
		window.speechSynthesis.speak(u);
	} catch { /* ignore */ }
}

export function speakJapanese(text: string, rate = 0.95): void {
	if (typeof window === 'undefined') return;
	const clean = trimTts(text);
	if (!clean) return;
	const seq = ++playSeq;
	stopActive();
	const cached = cache.get(clean);
	if (cached) { playUrl(cached, rate); return; }
	void fetchTtsUrl(clean).then((url) => {
		if (seq !== playSeq) return;
		if (url) playUrl(url, rate);
		else browserFallback(clean, rate);
	});
}

export function preloadJapaneseAudio(texts: string[]): void {
	if (typeof window === 'undefined') return;
	const queue = [...new Set(texts.map(trimTts).filter((t) => t && !cache.has(t)))];
	let idx = 0;
	const run = async () => { while (idx < queue.length) await fetchTtsUrl(queue[idx++]); };
	for (let i = 0; i < Math.min(2, queue.length); i++) void run();
}

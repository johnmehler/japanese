/**
 * Studio-quality Japanese pronunciation powered by /api/tts
 * with client-side Blob URL caching + Vercel CDN caching, monotonic playback sequencing
 * (preventing out-of-order async playback), and browser speechSynthesis fallback.
 */

import { base } from '$app/paths';

const MAX_CACHE_ENTRIES = 250;
const MAX_TTS_CHARS = 160;

const audioUrlCache = new Map<string, string>();
const inflightFetches = new Map<string, Promise<string | null>>();
let activeAudio: HTMLAudioElement | null = null;
let playSeq = 0;

function trimTextForTts(text: string): string {
	const clean = text.trim();
	if (clean.length <= MAX_TTS_CHARS) return clean;
	return clean.slice(0, MAX_TTS_CHARS).trim();
}

function setCachedUrl(key: string, objectUrl: string): void {
	if (audioUrlCache.has(key)) {
		audioUrlCache.delete(key);
	}
	audioUrlCache.set(key, objectUrl);
	while (audioUrlCache.size > MAX_CACHE_ENTRIES) {
		const oldestKey = audioUrlCache.keys().next().value;
		if (oldestKey === undefined) break;
		const oldestUrl = audioUrlCache.get(oldestKey);
		audioUrlCache.delete(oldestKey);
		if (oldestUrl) {
			try {
				URL.revokeObjectURL(oldestUrl);
			} catch {
				// ignore
			}
		}
	}
}

async function fetchTtsUrl(text: string): Promise<string | null> {
	const clean = trimTextForTts(text);
	if (!clean) return null;

	const cached = audioUrlCache.get(clean);
	if (cached) return cached;

	const existing = inflightFetches.get(clean);
	if (existing) return existing;

	const promise = (async () => {
		try {
			const res = await fetch(`${base}/api/tts?v=3&text=${encodeURIComponent(clean)}`);
			if (!res.ok) return null;
			const blob = await res.blob();
			if (blob.size === 0) return null;
			const objectUrl = URL.createObjectURL(blob);
			setCachedUrl(clean, objectUrl);
			return objectUrl;
		} catch {
			return null;
		} finally {
			inflightFetches.delete(clean);
		}
	})();

	inflightFetches.set(clean, promise);
	return promise;
}

function cancelActivePlayback(): void {
	if (activeAudio) {
		activeAudio.pause();
		activeAudio.currentTime = 0;
		activeAudio = null;
	}
	if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
		try {
			window.speechSynthesis.cancel();
		} catch {
			// ignore
		}
	}
}

function speakWithBrowserFallback(text: string, rate: number): void {
	if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
	try {
		const voices = window.speechSynthesis.getVoices();
		const jaVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
		if (!jaVoice) return;

		window.speechSynthesis.cancel();
		const utterance = new SpeechSynthesisUtterance(text);
		utterance.lang = 'ja-JP';
		utterance.voice = jaVoice;
		utterance.rate = rate;
		window.speechSynthesis.speak(utterance);
	} catch {
		// ignore
	}
}

export function speakJapanese(text: string, rate = 0.95): void {
	if (typeof window === 'undefined') return;
	const clean = trimTextForTts(text);
	if (!clean) return;

	const seq = ++playSeq;
	cancelActivePlayback();

	const cachedUrl = audioUrlCache.get(clean);
	if (cachedUrl) {
		playUrl(cachedUrl, rate);
		return;
	}

	void fetchTtsUrl(clean).then((url) => {
		if (seq !== playSeq) return; // A newer speech request superseded this one
		if (url) {
			playUrl(url, rate);
		} else {
			speakWithBrowserFallback(clean, rate);
		}
	});
}

function playUrl(url: string, rate: number): void {
	try {
		cancelActivePlayback();
		const audio = new Audio(url);
		audio.playbackRate = Math.max(0.5, Math.min(2, rate));
		activeAudio = audio;
		void audio.play().catch(() => {
			// Ignore autoplay block if triggered outside user gesture
		});
	} catch {
		// ignore
	}
}

/**
 * Quietly warms the audio cache for a small batch of items (e.g. a unit's preview cards)
 * so clicking them plays with zero latency.
 */
export function preloadJapaneseAudio(texts: string[]): void {
	if (typeof window === 'undefined') return;
	const unique = [...new Set(texts.map(trimTextForTts).filter(Boolean))].filter(
		(t) => !audioUrlCache.has(t)
	);
	if (unique.length === 0) return;

	let idx = 0;
	const concurrency = 2;
	const runNext = async () => {
		while (idx < unique.length) {
			const item = unique[idx++];
			await fetchTtsUrl(item);
		}
	};
	for (let i = 0; i < Math.min(concurrency, unique.length); i++) {
		void runNext();
	}
}

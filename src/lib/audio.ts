/**
 * Studio-quality Japanese pronunciation powered by /api/tts (Gemini 3.8 Flash Lite TTS)
 * with client-side Blob URL caching + Vercel CDN caching, and fallback to browser speechSynthesis
 * only if a native ja-JP voice is actually installed.
 */

import { base } from '$app/paths';

const audioUrlCache = new Map<string, string>();
const inflightFetches = new Map<string, Promise<string | null>>();
let activeAudio: HTMLAudioElement | null = null;

async function fetchTtsUrl(text: string): Promise<string | null> {
	const cached = audioUrlCache.get(text);
	if (cached) return cached;

	const existing = inflightFetches.get(text);
	if (existing) return existing;

	const promise = (async () => {
		try {
			const res = await fetch(`${base}/api/tts?v=3&text=${encodeURIComponent(text)}`);
			if (!res.ok) return null;
			const blob = await res.blob();
			if (blob.size === 0) return null;
			const objectUrl = URL.createObjectURL(blob);
			audioUrlCache.set(text, objectUrl);
			return objectUrl;
		} catch {
			return null;
		} finally {
			inflightFetches.delete(text);
		}
	})();

	inflightFetches.set(text, promise);
	return promise;
}

function speakWithBrowserFallback(text: string, rate: number): void {
	if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
	try {
		const voices = window.speechSynthesis.getVoices();
		const jaVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
		if (!jaVoice) return; // Avoid silent failure when OS has no Japanese voice installed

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
	const clean = text.trim();
	if (!clean) return;

	if (activeAudio) {
		activeAudio.pause();
		activeAudio.currentTime = 0;
		activeAudio = null;
	}

	const cachedUrl = audioUrlCache.get(clean);
	if (cachedUrl) {
		playUrl(cachedUrl);
		return;
	}

	void fetchTtsUrl(clean).then((url) => {
		if (url) {
			playUrl(url);
		} else {
			speakWithBrowserFallback(clean, rate);
		}
	});
}

function playUrl(url: string): void {
	try {
		if (activeAudio) {
			activeAudio.pause();
		}
		const audio = new Audio(url);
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
	const unique = [...new Set(texts.map((t) => t.trim()).filter(Boolean))].filter(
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

export function isSpeechSupported(): boolean {
	return typeof window !== 'undefined';
}

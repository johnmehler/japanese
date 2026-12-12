/**
 * Lightweight Japanese speech synthesis helper using the browser Web Speech API.
 * Gracefully no-ops in SSR or browsers without speechSynthesis.
 */
export function speakJapanese(text: string, rate = 0.92): void {
	if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
	const clean = text.trim();
	if (!clean) return;

	try {
		window.speechSynthesis.cancel();
		const utterance = new SpeechSynthesisUtterance(clean);
		utterance.lang = 'ja-JP';
		utterance.rate = rate;

		const voices = window.speechSynthesis.getVoices();
		const jaVoice =
			voices.find((v) => v.lang.toLowerCase().startsWith('ja') && v.localService) ??
			voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
		if (jaVoice) {
			utterance.voice = jaVoice;
		}
		window.speechSynthesis.speak(utterance);
	} catch {
		// Ignore speech synthesis errors on restricted platforms
	}
}

export function isSpeechSupported(): boolean {
	return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

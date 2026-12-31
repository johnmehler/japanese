import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' };

export const GET: RequestHandler = async ({ url }) => {
	const rawText = (url.searchParams.get('text') ?? '').trim();
	if (!rawText || rawText.length > 160) return new Response('Missing or invalid text parameter', { status: 400 });

	try {
		const res = await fetch(`https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(rawText)}`, {
			headers: {
				'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
				Referer: 'https://translate.google.com/'
			}
		});
		if (res.ok) {
			const buf = await res.arrayBuffer();
			if (buf.byteLength > 200) {
				return new Response(buf, { status: 200, headers: { 'Content-Type': res.headers.get('content-type') || 'audio/mpeg', ...CACHE_HEADERS } });
			}
		}
	} catch { /* fall through to Gemini TTS */ }

	const apiKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || env.GEMINI_API_KEY?.trim();
	if (!apiKey) return new Response('TTS unavailable', { status: 503 });

	try {
		const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
			body: JSON.stringify({
				contents: [{ role: 'user', parts: [{ text: rawText }] }],
				generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } }
			})
		});
		if (!res.ok) return new Response(`Upstream TTS error (${res.status})`, { status: 502 });
		const data = await res.json();
		const part = data?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: { data?: string; mimeType?: string } }) => p?.inlineData?.data);
		if (!part?.inlineData?.data) return new Response('No audio returned', { status: 502 });
		const bytes = Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0));
		return new Response(bytes, { status: 200, headers: { 'Content-Type': part.inlineData.mimeType || 'audio/wav', ...CACHE_HEADERS } });
	} catch {
		return new Response('TTS generation failed', { status: 500 });
	}
};

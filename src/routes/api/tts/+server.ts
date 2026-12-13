import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const FALLBACK_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const FALLBACK_TTS_VOICE = 'Kore';

const CACHE_HEADERS = {
	'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable'
};

export const GET: RequestHandler = async ({ url }) => {
	const rawText = (url.searchParams.get('text') ?? '').trim();
	if (!rawText || rawText.length > 160) {
		return new Response('Missing or invalid text parameter', { status: 400 });
	}

	// Primary: clean, neutral, standard Tokyo Japanese dictionary TTS (no expressive acting on single kana)
	try {
		const googleTtsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(rawText)}`;
		const res = await fetch(googleTtsUrl, {
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
				Referer: 'https://translate.google.com/'
			}
		});

		if (res.ok) {
			const buf = await res.arrayBuffer();
			if (buf.byteLength > 200) {
				return new Response(buf, {
					status: 200,
					headers: {
						'Content-Type': res.headers.get('content-type') || 'audio/mpeg',
						...CACHE_HEADERS
					}
				});
			}
		}
	} catch {
		// Fall through to Gemini TTS fallback
	}

	// Fallback: Gemini TTS if neutral endpoint is unavailable
	const apiKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
	if (!apiKey) {
		return new Response('TTS unavailable', { status: 503 });
	}

	try {
		const res = await fetch(
			`https://generativelanguage.googleapis.com/v1beta/models/${FALLBACK_TTS_MODEL}:generateContent`,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'x-goog-api-key': apiKey
				},
				body: JSON.stringify({
					contents: [{ role: 'user', parts: [{ text: rawText }] }],
					generationConfig: {
						responseModalities: ['AUDIO'],
						speechConfig: {
							voiceConfig: {
								prebuiltVoiceConfig: { voiceName: FALLBACK_TTS_VOICE }
							}
						}
					}
				})
			}
		);

		if (!res.ok) {
			return new Response(`Upstream TTS error (${res.status})`, { status: 502 });
		}

		const data = await res.json();
		const part = data?.candidates?.[0]?.content?.parts?.find(
			(p: { inlineData?: { data?: string; mimeType?: string } }) => p?.inlineData?.data
		);
		const base64: string | undefined = part?.inlineData?.data;
		const mimeType: string = part?.inlineData?.mimeType || 'audio/wav';
		if (!base64) {
			return new Response('No audio returned', { status: 502 });
		}

		const binaryStr = atob(base64);
		const bytes = new Uint8Array(binaryStr.length);
		for (let i = 0; i < binaryStr.length; i++) {
			bytes[i] = binaryStr.charCodeAt(i);
		}

		return new Response(bytes, {
			status: 200,
			headers: {
				'Content-Type': mimeType,
				...CACHE_HEADERS
			}
		});
	} catch {
		return new Response('TTS generation failed', { status: 500 });
	}
};

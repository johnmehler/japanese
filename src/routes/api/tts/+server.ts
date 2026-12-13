import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const TTS_VOICE = 'Kore';

export const GET: RequestHandler = async ({ url }) => {
	const rawText = (url.searchParams.get('text') ?? '').trim();
	if (!rawText || rawText.length > 120) {
		return new Response('Missing or invalid text parameter', { status: 400 });
	}

	const apiKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
	if (!apiKey) {
		return new Response('TTS API key not configured', { status: 503 });
	}

	try {
		const res = await fetch(
			`https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'x-goog-api-key': apiKey
				},
				body: JSON.stringify({
					contents: [
						{
							role: 'user',
							parts: [
								{
									text: rawText
								}
							]
						}
					],
					generationConfig: {
						responseModalities: ['AUDIO'],
						speechConfig: {
							voiceConfig: {
								prebuiltVoiceConfig: {
									voiceName: TTS_VOICE
								}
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
				'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable'
			}
		});
	} catch {
		return new Response('TTS generation failed', { status: 500 });
	}
};

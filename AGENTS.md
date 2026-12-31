# Agent Instructions — Nihongo Path (`japanese`)

## Git & Deployment Policy (Required)
- **Never deploy (`vercel --prod` or `vercel deploy`) without committing and pushing to Git first.**
- You are allowed to commit and push changes whenever appropriate — always ensure `git status` is clean and pushed to the remote **before** running any Vercel deployment.

## Architecture & Pedagogy Conventions
- **Primary Experience (`/`):** Guided 12-unit sequential Fluency Path combining SM-2 spaced repetition (`src/lib/pathStore.ts`) + Jane Street Socratic Tutor mastery checks (`src/routes/api/path-tutor/+server.ts`).
- **Kana-First & Progressive Kanji:** Units 1–7 stay kana-only; kanji substitution unlocks automatically in Units 8+ as kanji are learned (with an optional *Peek Kanji* toggle).
- **Kana-Phase Scope:** Units 1–5 Socratic checks must only test reading, voicing, glides, and mora timing — never quiz English vocabulary meanings for unlearned words.
- **Typography:** Use everyday modern Japanese Gothic sans-serif (`Hiragino Kaku Gothic ProN`, `Yu Gothic`, `Meiryo`, `Noto Sans JP`) — avoid serif/calligraphy fonts.
- **AI & Audio:**
  - Tutor endpoints (`src/lib/server/aiModel.ts`) and the desktop app (`src-tauri/src/tts_ai.rs`) use the direct Gemini API key only (`GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY`, or local AppData key on desktop) with `gemini-4-neon` (`thinkingLevel: 'low'`) — no Vercel AI Gateway or alternate AI backends.
  - Pronunciation (`src/routes/api/tts/+server.ts` + `src/lib/audio.ts`) uses neutral Tokyo Japanese dictionary TTS (`audio/mpeg`) cached on Vercel CDN + browser memory.

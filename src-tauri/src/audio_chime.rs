use serde::{Deserialize, Serialize};
use std::f64::consts::TAU;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ChimePreset {
    TempleBell,
    WarmFifth,
    DeepGong,
}

impl Default for ChimePreset {
    fn default() -> Self {
        Self::TempleBell
    }
}

struct PartialSpec {
    freq_hz: f64,
    amp: f64,
    decay_tau_s: f64,
    start_s: f64,
    attack_s: f64,
    pan: f64, // -1.0 left .. +1.0 right
}

const SAMPLE_RATE: u32 = 44_100;

fn raised_cosine_attack(dt: f64, attack_s: f64) -> f64 {
    if dt <= 0.0 {
        0.0
    } else if dt >= attack_s {
        1.0
    } else {
        0.5 * (1.0 - (std::f64::consts::PI * dt / attack_s).cos())
    }
}

fn preset_partials(preset: ChimePreset) -> (f64, Vec<PartialSpec>) {
    match preset {
        // Hand-hammered Japanese bronze singing bowl (Orin):
        // Deep warm D3 (146.83 Hz) blooming gently into resonant A3 (220.0 Hz)
        ChimePreset::TempleBell => (
            3.9,
            vec![
                // Subtle chest-warmth sub-root (D2)
                PartialSpec { freq_hz: 73.42, amp: 0.16, decay_tau_s: 1.45, start_s: 0.0, attack_s: 0.045, pan: 0.0 },
                // Primary D3 fundamental + slightly detuned twin partial for living bronze shimmer (0.62 Hz beat)
                PartialSpec { freq_hz: 146.83, amp: 0.56, decay_tau_s: 1.55, start_s: 0.0, attack_s: 0.028, pan: -0.10 },
                PartialSpec { freq_hz: 147.45, amp: 0.30, decay_tau_s: 1.48, start_s: 0.0, attack_s: 0.032, pan: 0.12 },
                // Warm fifth & octave bloom
                PartialSpec { freq_hz: 220.00, amp: 0.14, decay_tau_s: 0.95, start_s: 0.0, attack_s: 0.030, pan: -0.06 },
                PartialSpec { freq_hz: 293.66, amp: 0.15, decay_tau_s: 0.72, start_s: 0.0, attack_s: 0.024, pan: 0.08 },
                // Soft bronze modal overtone (~2.76x fundamental, decays quickly leaving velvety warmth)
                PartialSpec { freq_hz: 405.80, amp: 0.06, decay_tau_s: 0.36, start_s: 0.0, attack_s: 0.018, pan: -0.14 },
                // Gentle answering resonance a fifth higher (A3 220 Hz)
                PartialSpec { freq_hz: 220.00, amp: 0.38, decay_tau_s: 1.38, start_s: 0.36, attack_s: 0.034, pan: 0.12 },
                PartialSpec { freq_hz: 220.55, amp: 0.18, decay_tau_s: 1.30, start_s: 0.36, attack_s: 0.038, pan: -0.12 },
                PartialSpec { freq_hz: 329.63, amp: 0.09, decay_tau_s: 0.78, start_s: 0.36, attack_s: 0.030, pan: 0.05 },
                PartialSpec { freq_hz: 440.00, amp: 0.05, decay_tau_s: 0.45, start_s: 0.36, attack_s: 0.025, pan: -0.05 },
            ],
        ),
        // Warm Cello / Low Wooden Marimba Fifth: C3 (130.81 Hz) -> G3 (196.00 Hz)
        ChimePreset::WarmFifth => (
            3.5,
            vec![
                PartialSpec { freq_hz: 130.81, amp: 0.62, decay_tau_s: 1.35, start_s: 0.0, attack_s: 0.032, pan: -0.12 },
                PartialSpec { freq_hz: 131.26, amp: 0.24, decay_tau_s: 1.25, start_s: 0.0, attack_s: 0.036, pan: 0.10 },
                PartialSpec { freq_hz: 261.63, amp: 0.16, decay_tau_s: 0.65, start_s: 0.0, attack_s: 0.026, pan: 0.06 },
                PartialSpec { freq_hz: 196.00, amp: 0.52, decay_tau_s: 1.35, start_s: 0.38, attack_s: 0.036, pan: 0.14 },
                PartialSpec { freq_hz: 196.48, amp: 0.20, decay_tau_s: 1.28, start_s: 0.38, attack_s: 0.040, pan: -0.10 },
                PartialSpec { freq_hz: 392.00, amp: 0.09, decay_tau_s: 0.52, start_s: 0.38, attack_s: 0.028, pan: -0.06 },
            ],
        ),
        // Deep Meditative Gong / Drone Chord: A2 (110 Hz) + E3 (164.81 Hz) + A3 (220 Hz)
        ChimePreset::DeepGong => (
            4.1,
            vec![
                PartialSpec { freq_hz: 110.00, amp: 0.54, decay_tau_s: 1.75, start_s: 0.0, attack_s: 0.075, pan: -0.08 },
                PartialSpec { freq_hz: 110.45, amp: 0.28, decay_tau_s: 1.70, start_s: 0.0, attack_s: 0.080, pan: 0.08 },
                PartialSpec { freq_hz: 164.81, amp: 0.34, decay_tau_s: 1.55, start_s: 0.06, attack_s: 0.085, pan: 0.12 },
                PartialSpec { freq_hz: 165.24, amp: 0.16, decay_tau_s: 1.48, start_s: 0.06, attack_s: 0.090, pan: -0.12 },
                PartialSpec { freq_hz: 220.00, amp: 0.16, decay_tau_s: 1.10, start_s: 0.10, attack_s: 0.080, pan: 0.0 },
                PartialSpec { freq_hz: 329.63, amp: 0.06, decay_tau_s: 0.65, start_s: 0.12, attack_s: 0.070, pan: 0.06 },
            ],
        ),
    }
}

/// Synthesizes a 44.1 kHz, 16-bit Stereo PCM WAV buffer in memory.
pub fn synthesize_chime_wav(preset: ChimePreset, volume: f32) -> Vec<u8> {
    let gain = volume.clamp(0.05, 1.0) as f64;
    let (duration_s, partials) = preset_partials(preset);
    let num_frames = (duration_s * SAMPLE_RATE as f64) as usize;
    let fade_out_frames = (0.08 * SAMPLE_RATE as f64) as usize;

    let mut samples_l = vec![0.0_f64; num_frames];
    let mut samples_r = vec![0.0_f64; num_frames];

    for p in &partials {
        let start_frame = (p.start_s * SAMPLE_RATE as f64) as usize;
        let angle = (p.pan.clamp(-1.0, 1.0) + 1.0) * std::f64::consts::FRAC_PI_4;
        let pan_l = angle.cos();
        let pan_r = angle.sin();

        for i in start_frame..num_frames {
            let dt = (i - start_frame) as f64 / SAMPLE_RATE as f64;
            let env = raised_cosine_attack(dt, p.attack_s) * (-dt / p.decay_tau_s).exp();
            let val = p.amp * env * (TAU * p.freq_hz * dt).sin();
            samples_l[i] += val * pan_l;
            samples_r[i] += val * pan_r;
        }
    }

    // Normalize peak conservatively so even overlapping harmonics never clip, then apply soft limiter & tail fade
    let mut peak = 0.0_f64;
    for i in 0..num_frames {
        peak = peak.max(samples_l[i].abs()).max(samples_r[i].abs());
    }
    let norm = if peak > 0.0 { 0.84 / peak } else { 1.0 };

    let data_bytes = num_frames * 4; // 2 channels * 2 bytes per sample
    let mut wav = Vec::with_capacity(44 + data_bytes);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&((36 + data_bytes) as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16_u32.to_le_bytes()); // PCM chunk size
    wav.extend_from_slice(&1_u16.to_le_bytes()); // PCM format
    wav.extend_from_slice(&2_u16.to_le_bytes()); // stereo
    wav.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    wav.extend_from_slice(&(SAMPLE_RATE * 4).to_le_bytes()); // byte rate
    wav.extend_from_slice(&4_u16.to_le_bytes()); // block align
    wav.extend_from_slice(&16_u16.to_le_bytes()); // bits per sample
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(data_bytes as u32).to_le_bytes());

    for i in 0..num_frames {
        let tail = if i + fade_out_frames >= num_frames {
            let rem = (num_frames - i) as f64 / fade_out_frames as f64;
            0.5 * (1.0 - (std::f64::consts::PI * rem).cos())
        } else {
            1.0
        };
        let l = (samples_l[i] * norm * gain * tail).tanh();
        let r = (samples_r[i] * norm * gain * tail).tanh();
        let sl = (l * i16::MAX as f64).round().clamp(i16::MIN as f64, i16::MAX as f64) as i16;
        let sr = (r * i16::MAX as f64).round().clamp(i16::MIN as f64, i16::MAX as f64) as i16;
        wav.extend_from_slice(&sl.to_le_bytes());
        wav.extend_from_slice(&sr.to_le_bytes());
    }

    wav
}

#[cfg(target_os = "windows")]
pub fn play_chime_async(preset: ChimePreset, volume: f32) {
    use std::sync::{Mutex, OnceLock};
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};

    static ACTIVE_WAV: OnceLock<Mutex<Vec<u8>>> = OnceLock::new();
    let wav = synthesize_chime_wav(preset, volume);
    let slot = ACTIVE_WAV.get_or_init(|| Mutex::new(Vec::new()));

    if let Ok(mut guard) = slot.lock() {
        unsafe {
            // Stop any active playback BEFORE dropping the previous WAV buffer!
            PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0);
        }
        *guard = wav;
        let ptr = guard.as_ptr() as *const u16;
        unsafe {
            PlaySoundW(ptr, std::ptr::null_mut(), SND_MEMORY | SND_ASYNC | SND_NODEFAULT);
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn play_chime_async(_preset: ChimePreset, _volume: f32) {
    // Non-Windows platforms can be extended with rodio/afplay/aplay.
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_stereo_wav_for_all_presets() {
        for preset in [ChimePreset::TempleBell, ChimePreset::WarmFifth, ChimePreset::DeepGong] {
            let wav = synthesize_chime_wav(preset, 0.7);
            assert!(wav.len() > 44 + 44_100 * 4 * 3);
            assert_eq!(&wav[0..4], b"RIFF");
            assert_eq!(&wav[8..12], b"WAVE");
            assert_eq!(&wav[36..40], b"data");
            // Ensure the sound has real audible energy and ends silently at zero
            let mut max_abs: i32 = 0;
            for chunk in wav[44..].chunks_exact(2) {
                let s = i16::from_le_bytes([chunk[0], chunk[1]]) as i32;
                max_abs = max_abs.max(s.abs());
            }
            assert!(max_abs > 8_000 && max_abs <= i16::MAX as i32);
            let last_l = i16::from_le_bytes([wav[wav.len() - 4], wav[wav.len() - 3]]);
            let last_r = i16::from_le_bytes([wav[wav.len() - 2], wav[wav.len() - 1]]);
            assert!(last_l.abs() < 20 && last_r.abs() < 20);
        }
    }
}

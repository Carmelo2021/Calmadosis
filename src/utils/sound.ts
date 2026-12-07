/**
 * Plays a warm, comforting, harp-like Fmaj9 chime using Web Audio API
 * (soft low-pass filter, gentle attack, long natural decay — never startling for seniors).
 * Safe no-op in environments without AudioContext or before user gesture.
 */
export function playFriendlyChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime + 0.02;

    // Master warm low-pass filter so highs stay velvety and soothing
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.Q.setValueAtTime(0.7, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.85, now);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Warm Fmaj9 arpeggio: F4 -> A4 -> C5 -> E5 (gentle lullaby/music-box feel)
    const notes = [
      { freq: 349.23, delay: 0.0, peak: 0.095, decay: 1.35 },
      { freq: 440.0, delay: 0.19, peak: 0.085, decay: 1.3 },
      { freq: 523.25, delay: 0.38, peak: 0.08, decay: 1.45 },
      { freq: 659.25, delay: 0.58, peak: 0.07, decay: 1.6 },
    ];

    notes.forEach(({ freq, delay, peak, decay }) => {
      const start = now + delay;

      // Fundamental warm sine
      const oscMain = ctx.createOscillator();
      const gainMain = ctx.createGain();
      oscMain.type = 'sine';
      oscMain.frequency.setValueAtTime(freq, start);

      gainMain.gain.setValueAtTime(0.0001, start);
      gainMain.gain.linearRampToValueAtTime(peak, start + 0.07);
      gainMain.gain.exponentialRampToValueAtTime(0.0001, start + decay);

      oscMain.connect(gainMain);
      gainMain.connect(filter);
      oscMain.start(start);
      oscMain.stop(start + decay + 0.05);

      // Soft wooden/bell overtone (2nd harmonic, very gentle)
      const oscHarm = ctx.createOscillator();
      const gainHarm = ctx.createGain();
      oscHarm.type = 'triangle';
      oscHarm.frequency.setValueAtTime(freq * 2, start);

      gainHarm.gain.setValueAtTime(0.0001, start);
      gainHarm.gain.linearRampToValueAtTime(peak * 0.16, start + 0.05);
      gainHarm.gain.exponentialRampToValueAtTime(0.0001, start + decay * 0.55);

      oscHarm.connect(gainHarm);
      gainHarm.connect(filter);
      oscHarm.start(start);
      oscHarm.stop(start + decay * 0.6);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2600);
  } catch {
    // Ignore audio playback errors in restricted/headless contexts
  }
}

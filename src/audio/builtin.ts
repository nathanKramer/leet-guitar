/** The default engine: synthesized in the browser, nothing to download. */
import { midiToFrequency } from "../model/music";
import type { ID, Song, Track } from "../model/types";
import { audio } from "./context";
import { DrumSynth } from "./drums";
import { PianoSynth } from "./piano";
import type { SoundEngine } from "./engine";
import type { Spread } from "./spread";

/**
 * How many times the initial noise burst is smoothed. More smoothing removes high harmonics
 * from the pluck: a guitar pick is bright, a bass played with fingers is round.
 */
const SMOOTHING: Record<"guitar" | "bass", number> = { guitar: 0, bass: 6 };

/** Karplus-Strong plucked string, rendered once per pitch and tone, and cached. */
/** Palm muting: extra smoothing (darker attack) and how long the damped string takes to die away (to -40 dB). */
const MUTED_SMOOTHING = 3;
const MUTED_DECAY_S = 0.3;

class PluckSynth {
  private cache = new Map<string, { buffer: AudioBuffer; rate: number }>();

  /** `take` keys the cache: each panned track renders its own noise bursts, so doubled parts don't sound identical. */
  private voice(
    midi: number,
    tone: "guitar" | "bass",
    muted: boolean,
    take: string,
  ) {
    const key = `${take}:${tone}:${midi}:${muted ? "pm" : ""}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const { ctx } = audio();
    const sr = ctx.sampleRate;
    const freq = midiToFrequency(midi);
    // The two-point average adds half a sample of delay; the leftover fractional
    // error is corrected with playbackRate so every pitch is in tune.
    const period = Math.max(2, Math.round(sr / freq - 0.5));
    const rate = (freq * (period + 0.5)) / sr;
    const length = Math.floor(sr * (muted ? MUTED_DECAY_S * 1.5 : 3));
    const buffer = ctx.createBuffer(1, length, sr);
    const out = buffer.getChannelData(0);
    const ring = new Float32Array(period);
    let prev = 0;
    for (let i = 0; i < period; i++) {
      // Slightly low-passed noise burst = softer pick attack.
      const r = Math.random() * 2 - 1;
      ring[i] = (r + prev) * 0.5;
      prev = r;
    }
    for (
      let pass = 0;
      pass < SMOOTHING[tone] + (muted ? MUTED_SMOOTHING : 0);
      pass++
    ) {
      let last = ring[period - 1];
      for (let i = 0; i < period; i++) {
        const cur = ring[i];
        ring[i] = (last + cur * 2 + ring[(i + 1) % period]) / 4;
        last = cur;
      }
    }
    // Smoothing lowers the burst's energy; bring it back up so loudness stays consistent.
    let peak = 0;
    for (let i = 0; i < period; i++) peak = Math.max(peak, Math.abs(ring[i]));
    if (peak > 0) for (let i = 0; i < period; i++) ring[i] /= peak;
    // The loop scales each sample once per period, so a palm mute's decay is set per period: the string
    // loses 40 dB over MUTED_DECAY_S whatever its pitch.
    const decay = muted ? Math.pow(0.01, 1 / (MUTED_DECAY_S * freq)) : 0.996;
    let idx = 0;
    for (let i = 0; i < length; i++) {
      const next = (idx + 1) % period;
      out[i] = ring[idx];
      ring[idx] = (ring[idx] + ring[next]) * 0.5 * decay;
      idx = next;
    }
    const v = { buffer, rate };
    this.cache.set(key, v);
    return v;
  }

  play(
    dest: AudioNode,
    midi: number,
    when: number,
    duration: number,
    velocity = 96,
    tone: "guitar" | "bass" = "guitar",
    muted = false,
    spread?: { take: string; cents: number },
  ): AudioScheduledSourceNode[] {
    const { ctx } = audio();
    const { buffer, rate } = this.voice(midi, tone, muted, spread?.take ?? "");
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate * Math.pow(2, (spread?.cents ?? 0) / 1200);
    const gain = ctx.createGain();
    const level = (velocity / 127) * 0.9;
    const release = 0.05;
    gain.gain.setValueAtTime(level, when);
    gain.gain.setValueAtTime(level, when + duration);
    gain.gain.linearRampToValueAtTime(0, when + duration + release);
    src.connect(gain).connect(dest);
    src.start(when);
    src.stop(when + duration + release + 0.01);
    return [src];
  }
}

/** A volume slider's position as gain: squared, like MIDI channel volume (see volumeValue), so it fades evenly by ear. */
const faderGain = (volume: number) => volume * volume;

export class BuiltInEngine implements SoundEngine {
  private strings = new PluckSynth();
  private piano = new PianoSynth();
  private drums = new DrumSynth();
  private sources = new Set<AudioScheduledSourceNode>();
  /** One channel strip per track (stereo panner into a volume fader), feeding the master bus. */
  private strips = new Map<ID, { pan: StereoPannerNode; fader: GainNode }>();
  /** The song last mixed: its levels and pans are newer than those of the copy playback started with. */
  private mixed: Song | undefined;
  private spread = new Map<ID, Spread>();
  /** Each track's pan at the current bar, as last mixed. */
  private pans = new Map<ID, number>();

  prepare(_song: Song) {
    this.drums.resetChoke();
  }

  private bus(track: Track): StereoPannerNode {
    let strip = this.strips.get(track.id);
    if (!strip) {
      const { ctx, master } = audio();
      const latest = this.mixed?.tracks[track.id] ?? track;
      strip = { pan: ctx.createStereoPanner(), fader: ctx.createGain() };
      strip.pan.pan.value = this.pans.get(track.id) ?? latest.pan;
      strip.fader.gain.value = faderGain(latest.volume);
      strip.pan.connect(strip.fader).connect(master);
      this.strips.set(track.id, strip);
    }
    return strip.pan;
  }

  mix(song: Song, spread: Map<ID, Spread>, pans: Map<ID, number>) {
    this.mixed = song;
    this.spread = spread;
    this.pans = pans;
    for (const [id, strip] of this.strips) {
      const track = song.tracks[id];
      if (!track) {
        strip.fader.disconnect();
        this.strips.delete(id);
        continue;
      }
      // Short glides so moving a slider during playback doesn't click.
      const now = strip.pan.context.currentTime;
      const pan = pans.get(id) ?? track.pan;
      if (strip.pan.pan.value !== pan)
        strip.pan.pan.setTargetAtTime(pan, now, 0.01);
      const gain = faderGain(track.volume);
      if (strip.fader.gain.value !== gain)
        strip.fader.gain.setTargetAtTime(gain, now, 0.01);
    }
  }

  schedulePan(track: Track, pan: number, when: number) {
    this.bus(track).pan.setTargetAtTime(pan, when, 0.01);
  }

  playNote(
    track: Track,
    pitch: number,
    when: number,
    duration: number,
    velocity: number,
    palmMute = false,
  ) {
    const dest = this.bus(track);
    const spread = this.spread.get(track.id);
    const nodes =
      track.kind === "drums"
        ? this.drums.play(pitch, when, velocity, dest)
        : track.kind === "piano"
          ? this.piano.play(
              pitch,
              when,
              duration,
              velocity,
              dest,
              spread?.cents,
            )
          : this.strings.play(
              dest,
              pitch,
              when,
              duration,
              velocity,
              track.kind,
              palmMute,
              spread && { take: track.id, cents: spread.cents },
            );
    for (const n of nodes) {
      this.sources.add(n);
      n.addEventListener("ended", () => this.sources.delete(n));
    }
  }

  preview(_song: Song, track: Track, pitch: number, palmMute = false) {
    const when = audio().ctx.currentTime + 0.01;
    const dest = this.bus(track);
    if (track.kind === "drums") this.drums.play(pitch, when, 100, dest);
    else if (track.kind === "piano")
      this.piano.play(pitch, when, 0.6, 96, dest);
    else if (palmMute)
      this.strings.play(dest, pitch, when, MUTED_DECAY_S, 82, track.kind, true);
    else this.strings.play(dest, pitch, when, 0.6, 96, track.kind);
  }

  stopAll() {
    // Drop pan changes scheduled ahead; the Player mixes the pans for where it stopped.
    const now = audio().ctx.currentTime;
    for (const { pan } of this.strips.values()) {
      pan.pan.cancelScheduledValues(now);
      pan.pan.setValueAtTime(pan.pan.value, now);
    }
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* not started or already stopped */
      }
    }
    this.sources.clear();
  }

  dispose() {
    this.stopAll();
    for (const s of this.strips.values()) s.fader.disconnect();
    this.strips.clear();
  }
}

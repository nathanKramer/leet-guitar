import { ticksToSeconds } from "../model/durations";
import { palmMuted } from "../midi/channels";
import { notePitch } from "../model/drums";
import type { ID, Note, Song } from "../model/types";
import { audio } from "./context";
import type { SoundEngine } from "./engine";
import { meter } from "../model/meter";
import { panAt, panChanges } from "../model/pan";
import { countInClicks, scheduleClicks } from "./metronome";
import { NO_SPREAD, trackSpread, type Spread } from "./spread";

/** How far ahead notes are handed to the engine, and how often the scheduler runs. */
export const LOOKAHEAD_S = 0.2;
const TICK_MS = 25;

/**
 * Index of the first note at or after `horizonTick`. Notes before it (from `from`) are due for scheduling.
 * `notes` must be sorted by start.
 */
export function dueUntil(
  notes: Note[],
  from: number,
  horizonTick: number,
): number {
  let i = from;
  while (i < notes.length && notes[i].start < horizonTick) i++;
  return i;
}

/**
 * Owns playback timing. Notes are handed to the current engine a short window ahead of time
 * (rather than all at once) so that stopping is immediate for every engine.
 */
export class Player {
  private engine: SoundEngine;
  private raf = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private onEnd: (() => void) | undefined;
  private active = false;
  private cancelClicks: (() => void) | undefined;
  /** The song last mixed, so a newly selected engine starts with the same mix. */
  private song: Song | undefined;
  private spread = new Map<ID, Spread>();
  /** The bar the editor's cursor is in, whose pans apply when stopped (previews sound as that bar would). */
  private cursorBar = 0;
  /** The bar playback is in, whose pans apply while playing (later pan changes are scheduled ahead). */
  private playBar: number | null = null;

  constructor(engine: SoundEngine) {
    this.engine = engine;
  }

  /** Switch engines. The caller owns engine lifetimes (a loaded SoundFont outlives switching away). */
  setEngine(engine: SoundEngine) {
    if (engine === this.engine) return;
    this.stop();
    this.engine = engine;
    this.remix();
  }

  /** Keep the engine's mix (volume, pan) in step with the song, including during playback. */
  mix(song: Song) {
    this.song = song;
    this.spread = trackSpread(song);
    this.remix();
  }

  /** Follow the editor's cursor, so a track's pan when stopped is its pan at the cursor's bar. */
  setCursorBar(bar: number) {
    if (bar === this.cursorBar) return;
    this.cursorBar = bar;
    if (this.playBar === null) this.remix();
  }

  private remix() {
    const song = this.song;
    if (!song) return;
    const bar = this.playBar ?? this.cursorBar;
    const pans = new Map(
      Object.keys(song.tracks).map((id) => [id, panAt(song, id, bar)]),
    );
    this.engine.mix(song, this.spread, pans);
  }

  preview(song: Song, trackId: ID, pitch: number, palmMute = false) {
    const track = song.tracks[trackId];
    if (track) this.engine.preview(song, track, pitch, palmMute);
  }

  async play(
    song: Song,
    fromTick: number,
    isSilenced: (trackId: ID) => boolean,
    onTick: (tick: number) => void,
    onEnd: () => void,
    /** Play a bar of metronome clicks first; `onCount` hears each beat of it (1, 2, …), then null. */
    countIn?: { onCount: (beat: number | null) => void },
  ) {
    this.stop();
    this.active = true;
    this.onEnd = onEnd;
    const engine = this.engine;
    await engine.prepare(song);
    if (this.onEnd !== onEnd) return; // stopped or restarted while preparing

    const { ctx } = audio();
    const bpm = song.meta.bpm;
    const secondsPerTick = ticksToSeconds(1, bpm);
    const start = ctx.currentTime + 0.08;
    // Count in with the time signature of the bar playback starts in.
    const m = meter(song);
    const count = countIn
      ? countInClicks({ ...song.meta, ...m.sigAt(m.barAt(fromTick)) })
      : null;
    if (count) this.cancelClicks = scheduleClicks(count.clicks, start);
    const t0 = start + (count?.seconds ?? 0);
    // Start at the pans of the bar playback starts in; later pan changes are scheduled as they come due.
    this.playBar = m.barAt(fromTick);
    this.remix();
    const pans = Object.keys(song.tracks)
      .flatMap((id) =>
        panChanges(song, id).map((p) => ({
          trackId: id,
          tick: m.barStart(p.bar),
          pan: p.pan,
        })),
      )
      .filter((p) => p.tick > fromTick)
      .sort((a, b) => a.tick - b.tick);
    const notes = Object.values(song.notes)
      .filter((n) => n.start >= fromTick && song.tracks[n.trackId])
      .sort((a, b) => a.start - b.start);
    const endTick = notes.reduce(
      (m, n) => Math.max(m, n.start + n.duration),
      fromTick,
    );
    const tickAt = (time: number) => fromTick + (time - t0) / secondsPerTick;

    let next = 0;
    let nextPan = 0;
    const schedule = () => {
      const horizon = tickAt(ctx.currentTime + LOOKAHEAD_S);
      for (; nextPan < pans.length && pans[nextPan].tick < horizon; nextPan++) {
        const p = pans[nextPan];
        const when =
          t0 +
          (p.tick - fromTick) * secondsPerTick +
          (this.spread.get(p.trackId) ?? NO_SPREAD).delay;
        engine.schedulePan(song.tracks[p.trackId], p.pan, when);
      }
      const due = dueUntil(notes, next, horizon);
      for (; next < due; next++) {
        const n = notes[next];
        if (isSilenced(n.trackId)) continue;
        const track = song.tracks[n.trackId];
        const { seconds, velocity } = palmMuted(
          n.palmMute,
          track,
          n.duration * secondsPerTick,
          n.velocity,
        );
        engine.playNote(
          track,
          notePitch(track, n),
          t0 +
            (n.start - fromTick) * secondsPerTick +
            (this.spread.get(n.trackId) ?? NO_SPREAD).delay,
          seconds,
          velocity,
          !!n.palmMute,
        );
      }
    };
    schedule();
    this.timer = setInterval(schedule, TICK_MS);

    let beat: number | null = null;
    const frame = () => {
      const now = ctx.currentTime;
      if (count) {
        const b =
          now < t0
            ? Math.max(1, Math.floor((now - start) / count.beatSeconds) + 1)
            : null;
        if (b !== beat) countIn!.onCount((beat = b));
      }
      const tick = Math.max(fromTick, tickAt(now));
      this.playBar = m.barAt(tick);
      if (now >= t0 && tick >= endTick) {
        this.finish();
        return;
      }
      onTick(tick);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Ends playback and reports it (used when the song runs out). */
  private finish() {
    const cb = this.onEnd;
    this.halt();
    this.remix();
    cb?.();
  }

  /** Stops playback. Only silences the engine if something was playing (silencing can mute briefly). */
  stop() {
    const wasActive = this.active;
    this.halt();
    if (wasActive) {
      this.engine.stopAll();
      this.remix();
    }
  }

  private halt() {
    this.active = false;
    this.playBar = null;
    this.cancelClicks?.();
    this.cancelClicks = undefined;
    cancelAnimationFrame(this.raf);
    clearInterval(this.timer);
    this.timer = undefined;
    this.onEnd = undefined;
  }
}

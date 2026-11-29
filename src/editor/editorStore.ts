import { useSyncExternalStore } from "react";
import type { BaseDuration } from "../model/durations";
import type { Block } from "../model/arrange";
import type { ID } from "../model/types";
import type { TickRange } from "./loop";

/**
 * The arrangement view's selection. `anchor` is where a Shift+arrow or drag selection grows from; `focus` is the
 * block the arrow keys move from.
 */
export interface ArrangeSelection {
  blocks: Block[];
  anchor: Block | null;
  focus: Block | null;
}

/** Row lengths the timeline can be set to (zoom in = fewer bars per row). */
export const BARS_PER_ROW = [0.25, 0.5, 1, 2, 4, 8];

/** Playback speeds, as a fraction of the song's tempo (slower for practice). */
export const PLAYBACK_SPEEDS = [1, 0.5, 0.25] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export type EntrySurface = "fretboard" | "piano";

/** Local, per-user UI state. Never synced or persisted with the document. */
export interface EditorState {
  /** Which view fills the main area: the note editor, or the bar-by-bar arrangement of all tracks. */
  view: "edit" | "arrange";
  /** Selected blocks (one track's bar) in the arrangement view. */
  arrSel: ArrangeSelection;
  trackId: ID;
  cursor: number;
  cursorString: number;
  base: BaseDuration;
  triplet: boolean;
  /** Dotted: one and a half times the base value. Never on together with `triplet`. */
  dotted: boolean;
  /** When on, entering a note doesn't advance the cursor (build chords). */
  chordMode: boolean;
  selection: ID[];
  playing: boolean;
  playhead: number | null;
  /** How many bars each timeline row holds; rows stack vertically and stretch to the timeline's width. */
  barsPerRow: number;
  /** Measured width (px) of the timeline. */
  rowWidth: number;
  /** Play a bar of metronome clicks before playback starts. */
  countIn: boolean;
  /** Playback plays at this fraction of the song's tempo. A local listening choice; the song's BPM is unchanged. */
  speed: PlaybackSpeed;
  /** Loop playback: repeat the selected bars (or the whole song) until stopped. */
  loop: boolean;
  /** The stretch being looped right now, or null when not playing a loop. */
  playingLoop: TickRange | null;
  /** The count-in beat being clicked right now (1, 2, …), or null when not counting in. */
  countBeat: number | null;
  /** Tracks silenced during playback (a local listening choice, not part of the song). */
  mutedTracks: ID[];
  /** Soloed tracks: while any are soloed, only they play (still a local listening choice). */
  soloTracks: ID[];
  /**
   * How to enter pitched notes: on a fretboard or a piano keyboard, whatever the track's instrument.
   * Null until chosen: each track uses its own (fretboard for guitar and bass, keys for piano).
   */
  entry: EntrySurface | null;
  /** The keyboard shortcuts overlay is open. */
  help: boolean;
  /** A short message for the status bar (e.g. what a paste had to change); clears itself. */
  notice: string | null;
}

export interface Store<T> {
  get: () => T;
  set: (patch: Partial<T> | ((s: T) => Partial<T>)) => void;
  subscribe: (fn: () => void) => () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = {
        ...state,
        ...(typeof patch === "function" ? patch(state) : patch),
      };
      listeners.forEach((fn) => fn());
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

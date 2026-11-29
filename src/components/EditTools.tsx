import * as act from "../editor/actions";
import type { EditorState } from "../editor/editorStore";
import { isStringed } from "../model/instruments";
import {
  BASE_DURATIONS,
  DURATION_LABELS,
  DURATION_NAMES,
} from "../model/durations";
import type { Song } from "../model/types";
import { editor } from "../session";

const DURATION_KEYS = {
  whole: "W",
  half: "H",
  quarter: "Q",
  eighth: "E",
  sixteenth: "S",
  thirtysecond: "[ ]",
} as const;

/** Note entry tools for the editor: note value, triplet, dotted, chord mode and palm mute. */
export function NoteTools({ song, ed }: { song: Song; ed: EditorState }) {
  return (
    <div className="note-tools">
      <div className="seg-group" role="radiogroup" aria-label="Note value">
        {BASE_DURATIONS.map((d) => (
          <button
            key={d}
            role="radio"
            aria-checked={ed.base === d}
            className={ed.base === d ? "seg active" : "seg"}
            onClick={() => act.setDuration(d)}
            title={`${DURATION_NAMES[d]} note (${DURATION_KEYS[d]}; [ / ] for shorter / longer)`}
          >
            {DURATION_LABELS[d]}
            <span className="key-hint">{DURATION_KEYS[d]}</span>
          </button>
        ))}
      </div>
      <div className="seg-group">
        <button
          className={ed.triplet ? "seg active triplet" : "seg triplet"}
          onClick={act.toggleTriplet}
          aria-pressed={ed.triplet}
          title="Triplet: 3 notes in the time of 2 (T)"
        >
          ³ Triplet
        </button>
        <button
          className={ed.dotted ? "seg active dotted" : "seg dotted"}
          onClick={act.toggleDotted}
          aria-pressed={ed.dotted}
          title="Dotted: one and a half times the note value (.)"
        >
          • Dotted
        </button>
        <button
          className={ed.chordMode ? "seg active" : "seg"}
          onClick={() => editor.set((s) => ({ chordMode: !s.chordMode }))}
          aria-pressed={ed.chordMode}
          title="Chord mode: placing a note doesn't advance the cursor (C, or hold Shift)"
        >
          Chord
        </button>
        <PalmMuteButton song={song} ed={ed} />
      </div>
    </div>
  );
}

/** Palm mute toggle for the selected guitar/bass notes; lit when they're all palm muted. */
function PalmMuteButton({ song, ed }: { song: Song; ed: EditorState }) {
  const track = song.tracks[ed.trackId];
  if (!track || !isStringed(track.kind)) return null;
  const sel = ed.selection.map((id) => song.notes[id]).filter(Boolean);
  const on = sel.length > 0 && sel.every((n) => n.palmMute);
  return (
    <button
      className={on ? "seg active" : "seg"}
      onClick={act.togglePalmMute}
      aria-pressed={on}
      disabled={!sel.length}
      title="Palm mute the selected notes (P)"
    >
      P.M.
    </button>
  );
}

/** Timeline zoom: how many bars each row holds. */
export function ZoomControl({ ed }: { ed: EditorState }) {
  return (
    <div className="zoom" title="Timeline zoom: bars per row">
      <button
        className="ghost"
        onClick={() => act.stepBarsPerRow(1)}
        aria-label="Zoom out (more bars per row)"
        title="Zoom out: more bars per row"
      >
        −
      </button>
      <span className="muted bars-per-row">{barsLabel(ed.barsPerRow)}/row</span>
      <button
        className="ghost"
        onClick={() => act.stepBarsPerRow(-1)}
        aria-label="Zoom in (fewer bars per row)"
        title="Zoom in: fewer bars per row"
      >
        +
      </button>
    </div>
  );
}

/** "4 bars", "1 bar", "½ bar", "¼ bar". */
function barsLabel(n: number) {
  const fraction: Record<number, string> = { 0.5: "½", 0.25: "¼" };
  return n >= 1
    ? `${n} ${n === 1 ? "bar" : "bars"}`
    : `${fraction[n] ?? n} bar`;
}

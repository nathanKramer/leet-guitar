import { meter } from "../model/meter";
import type { Song } from "../model/types";
import type { EditorState } from "./editorStore";

/** A stretch of the song, in ticks: `start` inclusive, `end` exclusive. */
export interface TickRange {
  start: number;
  end: number;
}

/** The whole bars from `first` to `last` (inclusive), as ticks. */
function barsRange(song: Song, first: number, last: number): TickRange {
  const m = meter(song);
  return { start: m.barStart(first), end: m.barStart(last + 1) };
}

/**
 * What loop playback repeats: the whole bars the selection spans (selected notes in the editor, selected blocks
 * in the arrangement), or with nothing selected, the song from bar 1 to the end of its last note's bar.
 * Null when there's nothing to loop (an empty song with no selection).
 */
export function loopRange(
  song: Song,
  ed: Pick<EditorState, "view" | "selection" | "arrSel">,
): TickRange | null {
  const m = meter(song);
  if (ed.view === "arrange") {
    const bars = ed.arrSel.blocks.map((b) => b.bar);
    if (bars.length)
      return barsRange(song, Math.min(...bars), Math.max(...bars));
  } else {
    const sel = ed.selection.map((id) => song.notes[id]).filter(Boolean);
    if (sel.length)
      return barsRange(
        song,
        m.barAt(Math.min(...sel.map((n) => n.start))),
        m.barAt(Math.max(...sel.map((n) => n.start + n.duration)) - 1),
      );
  }
  const notes = Object.values(song.notes).filter((n) => song.tracks[n.trackId]);
  if (!notes.length) return null;
  const end = Math.max(...notes.map((n) => n.start + n.duration));
  return barsRange(song, 0, m.barAt(end - 1));
}

/** Bars of a range, counting from 1, for labels: "bar 3" or "bars 3–4". */
export function describeLoop(song: Song, range: TickRange): string {
  const m = meter(song);
  const first = m.barAt(range.start) + 1;
  const last = m.barAt(range.end - 1) + 1;
  return first === last ? `bar ${first}` : `bars ${first}–${last}`;
}

import { useEffect, useRef } from "react";
import type { EditorState } from "../editor/editorStore";
import type { Song } from "../model/types";
import { editor } from "../session";

type Shortcut = [keys: string, what: string];
interface Group {
  title: string;
  /** Which view the group is about; the current view's groups are listed first. */
  view: "edit" | "arrange" | "both";
  keys: Shortcut[];
}

/** Shortcut groups, worded for the current track's kind where keys do different things on each. */
function groups(kind: string | undefined): Group[] {
  const piano = kind === "piano";
  const drums = kind === "drums";
  return [
    {
      title: "Playback and file",
      view: "both",
      keys: [
        ["Space", "Play / stop"],
        ["L", "Loop the selected bars (or the whole song)"],
        ["Ctrl Z", "Undo"],
        ["Ctrl Shift Z", "Redo"],
        ["Ctrl S", "Save"],
        ["Ctrl Shift S", "Save as"],
        ["Ctrl O", "Open"],
        ["?", "Show these shortcuts"],
      ],
    },
    {
      title: "Entering notes",
      view: "edit",
      keys: [
        ["W H Q E S", "Whole, half, quarter, eighth, sixteenth"],
        ["[ ]", "Shorter / longer note value"],
        ["T", "Triplet"],
        [".", "Dotted"],
        ["C", "Chord mode (or hold Shift while clicking)"],
        drums
          ? ["1–9", "Hit a pad"]
          : piano
            ? ["Click", "Click a key, or an empty cell in the roll"]
            : ["0–9", "Type a fret (two digits quickly for 10+)"],
        ...(piano || drums ? [] : [["P", "Palm mute"] as Shortcut]),
        ["Esc", "Clear selection (the next value change is for new notes)"],
      ],
    },
    {
      title: "Cursor and selection",
      view: "edit",
      keys: [
        ["← →", "Step the cursor, selecting the note there"],
        ["Shift ← →", "Grow / shrink the selection"],
        ["↑ ↓", drums ? "Kit piece" : piano ? "Key" : "String"],
        ["PgUp PgDn", "Previous / next row"],
        ["Home", "Back to the start"],
        ["Ctrl A", "Select all"],
      ],
    },
    {
      title: "Changing notes",
      view: "edit",
      keys: [
        ["Alt ← →", "Move in time"],
        [
          "Alt ↑ ↓",
          drums
            ? "Move to another kit piece"
            : piano
              ? "Semitone up / down"
              : "Next string, same pitch",
        ],
        ...(drums
          ? []
          : [
              [
                "Shift ↑ ↓",
                piano ? "Octave up / down" : "Fret up / down",
              ] as Shortcut,
            ]),
        ["Del", "Delete"],
        ["Ctrl C X V", "Copy, cut, paste at the cursor"],
      ],
    },
    {
      title: "Arrangement",
      view: "arrange",
      keys: [
        ["← → ↑ ↓", "Select a block"],
        ["Shift ← → ↑ ↓", "Grow the selection"],
        ["Alt ← →", "Move blocks (or whole bars) in time"],
        ["Alt ↑ ↓", "Move blocks to another track"],
        ["Ctrl C X V", "Copy, cut, paste"],
        ["Ctrl D", "Repeat the selection after itself"],
        ["Del", "Empty the blocks"],
        ["Shift Del", "Remove the bars"],
        ["I", "Insert a bar before the selection"],
        ["Enter", "Edit the block's notes"],
        ["Ctrl A", "Select the whole song"],
        ["Esc", "Deselect"],
      ],
    },
  ];
}

/** Every keyboard shortcut, grouped, in a dialog opened with "?" (or the toolbar's ? button). */
export function Shortcuts({ song, ed }: { song: Song; ed: EditorState }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const all = groups(song.tracks[ed.trackId]?.kind);
  const here = (g: Group) => g.view === ed.view || g.view === "both";
  const sorted = [...all.filter(here), ...all.filter((g) => !here(g))];
  const close = () => editor.set({ help: false });
  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div
        className="modal shortcuts"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        ref={ref}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header>
          <h2>Keyboard shortcuts</h2>
          <button className="ghost" onClick={close} aria-label="Close">
            ×
          </button>
        </header>
        <div className="shortcut-groups">
          {sorted.map((g) => (
            <section key={g.title} className={here(g) ? "" : "elsewhere"}>
              <h3>
                {g.title}
                {!here(g) && (
                  <span className="muted">
                    {g.view === "arrange" ? " · Arrange view" : " · Edit view"}
                  </span>
                )}
              </h3>
              <dl>
                {g.keys.map(([keys, what]) => (
                  <div key={keys + what}>
                    <dt>
                      {keys.split(" ").map((k, i) => (
                        <kbd key={i}>{k}</kbd>
                      ))}
                    </dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

import { useEffect } from "react";
import { Arrangement } from "./components/Arrangement";
import { DrumPads } from "./components/DrumPads";
import { Fretboard } from "./components/Fretboard";
import { PianoKeys } from "./components/PianoKeys";
import { Timeline } from "./components/Timeline";
import { NoteTools, ZoomControl } from "./components/EditTools";
import { Shortcuts } from "./components/Shortcuts";
import { Toolbar } from "./components/Toolbar";
import { TrackList } from "./components/TrackList";
import { entrySurface, selectTrack, setEntry } from "./editor/actions";
import { setView } from "./editor/arrange";
import { useStore, type EditorState } from "./editor/editorStore";
import { handleKeyDown } from "./editor/keyboard";
import { loadProjectFile } from "./editor/project";
import { sortedTracks } from "./model/commands";
import { describeDuration, describeNoteValue } from "./model/durations";
import { meter } from "./model/meter";
import type { Song } from "./model/types";
import { editor, usePeers, useSong } from "./session";

/** Bar.beat (+ ticks into the beat), counting from 1. */
function position(song: Song, tick: number) {
  const m = meter(song);
  const bar = m.barAt(tick);
  const beat = m.beatTicks(bar);
  const into = tick - m.barStart(bar);
  const sub = into % beat;
  return `${bar + 1}.${Math.floor(into / beat) + 1}${sub ? ` +${sub}t` : ""}`;
}

/** The few keys worth knowing in the current view, for the status bar ("?" lists the rest). */
function hints(song: Song, ed: EditorState): [string, string][] {
  if (ed.view === "arrange")
    return [
      ["Enter", "edit block"],
      ["Ctrl D", "duplicate"],
      ["Space", "play"],
    ];
  const kind = song.tracks[ed.trackId]?.kind;
  if (kind === "drums")
    return [
      ["1–9", "pads"],
      ["W H Q E S", "note value"],
      ["Space", "play"],
    ];
  if (kind === "piano")
    return [
      ["↑↓", "key"],
      ["W H Q E S", "note value"],
      ["Space", "play"],
    ];
  return [
    ["0–9", "type fret"],
    ["W H Q E S", "note value"],
    ["Space", "play"],
  ];
}

/** The surface for entering notes on the current track. */
function EntrySurface({ song, ed }: { song: Song; ed: EditorState }) {
  const track = song.tracks[ed.trackId];
  if (!track) return null;
  const surface = entrySurface(track, ed.entry);
  if (surface === "drums") return <DrumPads song={song} ed={ed} />;
  return surface === "fretboard" ? (
    <Fretboard song={song} ed={ed} />
  ) : (
    <PianoKeys song={song} ed={ed} />
  );
}

/** Fretboard or piano keys, for entering notes on any pitched track (drum tracks always get pads). */
function EntrySwitch({ song, ed }: { song: Song; ed: EditorState }) {
  const track = song.tracks[ed.trackId];
  if (!track) return null;
  const surface = entrySurface(track, ed.entry);
  if (surface === "drums") return null;
  const choice = (
    value: "fretboard" | "piano",
    label: string,
    title: string,
  ) => (
    <button
      role="radio"
      aria-checked={surface === value}
      className={surface === value ? "seg active" : "seg"}
      onClick={() => setEntry(value)}
      title={title}
    >
      {label}
    </button>
  );
  return (
    <div className="entry-switch" role="radiogroup" aria-label="Enter notes on">
      <span className="muted">Enter on</span>
      {choice(
        "fretboard",
        "Fretboard",
        "Enter notes on a fretboard (piano tracks get a standard-tuned guitar neck)",
      )}
      {choice(
        "piano",
        "Piano",
        "Enter notes on a piano keyboard (on guitar and bass, the string and fret are picked for you)",
      )}
    </div>
  );
}

export default function App() {
  const song = useSong();
  const ed = useStore(editor);
  const peers = usePeers();

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    // Dropping a project file anywhere on the page opens it.
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const onDragOver = (e: DragEvent) => {
      if (hasFile(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      e.preventDefault();
      void loadProjectFile(file);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  // The active track can disappear (deleted here, by undo, or by a collaborator).
  useEffect(() => {
    if (!song.tracks[ed.trackId]) {
      const first = sortedTracks(song)[0];
      if (first) selectTrack(first.id);
    }
  }, [song, ed.trackId]);

  const sel = ed.selection.map((id) => song.notes[id]).filter(Boolean);
  const selDur = sel.length === 1 ? describeDuration(sel[0].duration) : null;

  return (
    <div className="app">
      <Toolbar song={song} ed={ed} peers={peers} />
      <div className="workspace">
        <TrackList song={song} ed={ed} />
        <main>
          <div className="view-bar">
            <div className="view-tabs" role="tablist" aria-label="View">
              <button
                role="tab"
                aria-selected={ed.view === "edit"}
                className={ed.view === "edit" ? "seg active" : "seg"}
                onClick={() => setView("edit")}
                title="Edit the notes of one track"
              >
                Edit
              </button>
              <button
                role="tab"
                aria-selected={ed.view === "arrange"}
                className={ed.view === "arrange" ? "seg active" : "seg"}
                onClick={() => setView("arrange")}
                title="Arrange the song bar by bar, across all tracks"
              >
                Arrange
              </button>
            </div>
            {ed.view === "edit" && (
              <>
                <NoteTools song={song} ed={ed} />
                <div className="view-bar-end">
                  <ZoomControl ed={ed} />
                  <EntrySwitch song={song} ed={ed} />
                </div>
              </>
            )}
          </div>
          {ed.view === "arrange" ? (
            <Arrangement song={song} ed={ed} />
          ) : (
            <>
              <EntrySurface song={song} ed={ed} />
              <Timeline song={song} ed={ed} peers={peers} />
            </>
          )}
          <footer className="statusbar">
            <span>
              Cursor <b>{position(song, ed.cursor)}</b>
            </span>
            {ed.notice && (
              <span className="notice" role="status">
                {ed.notice}
              </span>
            )}
            <span hidden={ed.view === "arrange"}>
              {sel.length ? (
                <>
                  {sel.length} selected
                  {selDur && ` · ${describeNoteValue(selDur)}`}
                </>
              ) : (
                "No selection"
              )}
            </span>
            <span className="keys">
              {hints(song, ed).map(([k, what]) => (
                <span key={k}>
                  <kbd>{k}</kbd> {what}
                </span>
              ))}
              <button
                className="link"
                onClick={() => editor.set({ help: true })}
              >
                <kbd>?</kbd> All shortcuts
              </button>
            </span>
          </footer>
        </main>
      </div>
      {ed.help && <Shortcuts song={song} ed={ed} />}
    </div>
  );
}

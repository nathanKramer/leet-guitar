import { useRef, useState } from "react";
import * as act from "../editor/actions";
import {
  PLAYBACK_SPEEDS,
  useStore,
  type EditorState,
} from "../editor/editorStore";
import { newProject, openProject, saveProject } from "../editor/project";
import { describeLoop, loopRange } from "../editor/loop";
import {
  loadSoundFontFile,
  removeSoundFont,
  setSource,
  sound,
} from "../editor/sound";
import { downloadMidi } from "../midi/export";
import { timeSigBars } from "../editor/arrange";
import { setMeta } from "../model/commands";
import { BEAT_UNITS } from "../model/materialize";
import { meter } from "../model/meter";
import type { Song, TimeSig } from "../model/types";
import { awareness, docStore, editor } from "../session";
import type { PeerState } from "../sync/awareness";
import { Menu, MenuItem } from "./Menu";

const SPEED_LABELS = { 1: "1×", 0.5: "½×", 0.25: "¼×" } as const;

/** Text input that commits on blur / Enter, so typing doesn't create an edit per keystroke. */
function CommitInput(props: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  type?: string;
  min?: number;
  max?: number;
  title?: string;
}) {
  const [draft, setDraft] = useState(props.value);
  const [shown, setShown] = useState(props.value);
  if (props.value !== shown) {
    setShown(props.value);
    setDraft(props.value);
  }
  return (
    <input
      className={props.className}
      type={props.type ?? "text"}
      min={props.min}
      max={props.max}
      title={props.title}
      value={draft}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        // Spinner clicks and arrow keys on a number input step the value without
        // focusing or blurring it, so commit those right away. Typing produces an
        // InputEvent with an inputType like 'insertText'. Stepping has no inputType in
        // Chrome, and 'insertReplacementText' in Firefox.
        const inputType = (e.nativeEvent as InputEvent).inputType;
        const stepped = !inputType || inputType === "insertReplacementText";
        if (props.type === "number" && stepped && v !== props.value)
          props.onCommit(v);
      }}
      onBlur={() => draft !== props.value && props.onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(props.value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function Toolbar({
  song,
  ed,
  peers,
}: {
  song: Song;
  ed: EditorState;
  peers: PeerState[];
}) {
  const { meta } = song;
  return (
    <header className="toolbar">
      <div className="group">
        <span className="logo">leet·guitar</span>
        <CommitInput
          className="title"
          value={meta.title}
          title="Song title"
          onCommit={(v) => docStore.transact(setMeta({ title: v }))}
        />
        <FileMenu song={song} />
      </div>

      <div className="group transport">
        <button
          className="primary"
          onClick={act.togglePlay}
          title="Play / stop (Space)"
        >
          {ed.countBeat
            ? `■ ${ed.countBeat}…`
            : ed.playing
              ? "■ Stop"
              : "▶ Play"}
        </button>
        <button
          className={ed.loop ? "seg active" : "seg"}
          onClick={act.toggleLoop}
          aria-pressed={ed.loop}
          title={loopTitle(song, ed)}
        >
          ⟳ Loop
        </button>
        <button
          className={ed.countIn ? "seg active" : "seg"}
          onClick={act.toggleCountIn}
          aria-pressed={ed.countIn}
          title="Count-in: click one bar of the time signature before playback starts"
        >
          Count-in
        </button>
        <span className="speed" role="radiogroup" aria-label="Playback speed">
          {PLAYBACK_SPEEDS.map((sp) => (
            <button
              key={sp}
              role="radio"
              aria-checked={ed.speed === sp}
              className={ed.speed === sp ? "seg active" : "seg"}
              onClick={() => act.setSpeed(sp)}
              title={
                sp === 1
                  ? "Play at full tempo"
                  : `Practice: play at ${SPEED_LABELS[sp]} tempo (${Math.round(meta.bpm * sp)} BPM)`
              }
            >
              {SPEED_LABELS[sp]}
            </button>
          ))}
        </span>
        <label className="field">
          BPM
          <CommitInput
            type="number"
            min={20}
            max={400}
            value={String(meta.bpm)}
            onCommit={(v) => {
              const bpm = Math.round(Number(v));
              if (bpm >= 20 && bpm <= 400)
                docStore.transact(setMeta({ bpm }), { coalesce: "meta.bpm" });
            }}
          />
        </label>
        <TimeSigControl song={song} ed={ed} />
      </div>

      <div className="group">
        <button
          className="ghost"
          onClick={act.undo}
          disabled={!docStore.canUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          ↶
        </button>
        <button
          className="ghost"
          onClick={act.redo}
          disabled={!docStore.canRedo}
          title="Redo (Ctrl+Shift+Z)"
          aria-label="Redo"
        >
          ↷
        </button>
      </div>

      <div className="group toolbar-end">
        <SoundMenu />
        <button
          className="ghost help-btn"
          onClick={() => editor.set({ help: true })}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
        >
          ?
        </button>
        <div
          className="peers"
          title="People editing this document (open another tab to try it)"
        >
          {[awareness.local, ...peers].map((p) => (
            <span
              key={p.actor}
              className="avatar"
              style={{ background: p.color }}
              title={p.name}
            >
              {p.name.replace("Guest ", "").slice(0, 2).toUpperCase()}
            </span>
          ))}
        </div>
      </div>
    </header>
  );
}

function loopTitle(song: Song, ed: EditorState) {
  const range = ed.playingLoop ?? loopRange(song, ed);
  const what = range
    ? describeLoop(song, range)
    : "the selected bars, or the whole song";
  return `Loop playback: repeat ${what} until stopped (L). Select notes or bars to loop just those.`;
}

function FileMenu({ song }: { song: Song }) {
  return (
    <Menu label="File" className="ghost" title="New, open, save and export">
      {(close) => {
        const pick = (fn: () => void) => () => {
          close();
          fn();
        };
        return (
          <>
            <MenuItem
              onSelect={pick(newProject)}
              title="Start a new, empty project (Ctrl+Z undoes this)"
            >
              New
            </MenuItem>
            <MenuItem
              onSelect={pick(() => void openProject())}
              shortcut="Ctrl O"
              title="Open a project file, or drop one on the page"
            >
              Open…
            </MenuItem>
            <MenuItem
              onSelect={pick(() => void saveProject())}
              shortcut="Ctrl S"
            >
              Save
            </MenuItem>
            <MenuItem
              onSelect={pick(() => void saveProject(true))}
              shortcut="Ctrl Shift S"
            >
              Save as…
            </MenuItem>
            <hr />
            <MenuItem
              onSelect={pick(() => downloadMidi(song, "per-track"))}
              title="One MIDI channel per track"
            >
              Export MIDI
            </MenuItem>
            <MenuItem
              onSelect={pick(() => downloadMidi(song, "per-string"))}
              title="One MIDI channel per guitar string: the layout MIDI guitar controllers and many tab editors use"
            >
              Export MIDI, 1 channel per string
            </MenuItem>
          </>
        );
      }}
    </Menu>
  );
}

/**
 * The time signature of the current bar (the cursor's, or in the arrangement the selected bars). Changing it
 * changes it from that bar up to the next change, or in the arrangement for just the selected bars.
 */
function TimeSigControl({ song, ed }: { song: Song; ed: EditorState }) {
  const { first, last } = timeSigBars(ed);
  const m = meter(song);
  const sig = m.sigAt(first);
  const bars =
    last === undefined
      ? null
      : last === first
        ? `bar ${first + 1}`
        : `bars ${first + 1}–${last + 1}`;
  const title = bars
    ? `Time signature of ${bars} (the bars after keep theirs)`
    : `Time signature from bar ${first + 1}${m.nextChange(first) < Infinity ? ` to bar ${m.nextChange(first)}` : " on"}`;
  const set = (patch: Partial<TimeSig>) =>
    act.setTimeSig({ ...sig, ...patch }, first, last);
  return (
    <label className="field" title={title}>
      {bars
        ? last === first
          ? `Bar ${first + 1}`
          : `Bars ${first + 1}–${last! + 1}`
        : `Time (bar ${first + 1})`}
      <select
        value={sig.beatsPerBar}
        onChange={(e) => set({ beatsPerBar: Number(e.target.value) })}
      >
        {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
      /
      <select
        value={sig.beatUnit}
        onChange={(e) => set({ beatUnit: Number(e.target.value) })}
      >
        {BEAT_UNITS.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );
}

/** Built-in synth vs a SoundFont loaded from disk (local preference, not synced). */
function SoundMenu() {
  const st = useStore(sound);
  const fileRef = useRef<HTMLInputElement>(null);
  const current =
    st.source === "soundfont" && st.fontName ? st.fontName : "Built-in synth";
  return (
    <div className="sound">
      <Menu
        label={st.loading ? "Loading…" : `♪ ${current}`}
        className="ghost sound-btn"
        disabled={st.loading}
        width={300}
        title="Playback sound. A SoundFont is loaded from your computer and kept in this browser only."
      >
        {(close) => (
          <>
            <MenuItem
              checked={st.source === "builtin"}
              onSelect={() => {
                close();
                setSource("builtin");
              }}
            >
              Built-in synth
            </MenuItem>
            {st.fontName && (
              <MenuItem
                checked={st.source === "soundfont"}
                onSelect={() => {
                  close();
                  setSource("soundfont");
                }}
              >
                {st.fontName}
              </MenuItem>
            )}
            <hr />
            <MenuItem
              onSelect={() => {
                close();
                fileRef.current?.click();
              }}
              title="Pick an .sf2, .sf3 or .dls file from your computer"
            >
              {st.fontName ? "Replace SoundFont…" : "Load SoundFont…"}
            </MenuItem>
            {st.fontName && (
              <MenuItem
                onSelect={() => {
                  close();
                  void removeSoundFont();
                }}
              >
                Remove SoundFont from this browser
              </MenuItem>
            )}
          </>
        )}
      </Menu>
      <input
        ref={fileRef}
        type="file"
        accept=".sf2,.sf3,.dls"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void loadSoundFontFile(file);
        }}
      />
      {st.error && (
        <span className="sound-error" role="alert">
          {st.error}
        </span>
      )}
    </div>
  );
}

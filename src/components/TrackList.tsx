import { useState } from "react";
import * as act from "../editor/actions";
import type { EditorState } from "../editor/editorStore";
import { useStore } from "../editor/editorStore";
import { sound } from "../editor/sound";
import { sortedTracks } from "../model/commands";
import { familyOf, groupByFamily, type Instrument } from "../model/gm";
import { instrumentChoices, isStringed } from "../model/instruments";
import { meter } from "../model/meter";
import { panAt, panChanges, panStart } from "../model/pan";
import { tuningLabel } from "../model/tunings";
import type { Song, Track, TrackKind } from "../model/types";
import { AddTrackMenu } from "./InstrumentPicker";
import { Patterns } from "./Patterns";
import { TuningPicker } from "./TuningPicker";

const ICONS: Record<TrackKind, string> = {
  guitar: "🎸",
  bass: "🎸",
  piano: "🎹",
  drums: "🥁",
};
/** Piano-roll tracks playing something other than a piano. */
const OTHER_INSTRUMENT_ICON = "🎵";

const key = (i: { bank: number; program: number }) => `${i.bank}:${i.program}`;

function instrumentName(track: Track, font: Instrument[] | null) {
  const found = instrumentChoices(track.kind, font).find(
    (i) => key(i) === key(track),
  );
  return (
    found?.name ??
    `${track.bank ? `Bank ${track.bank} ` : ""}Program ${track.program + 1}`
  );
}

/** The active track's instrument menu (grouped by family on piano-roll tracks, which can play anything). */
function InstrumentSelect({
  track,
  font,
}: {
  track: Track;
  font: Instrument[] | null;
}) {
  const choices = instrumentChoices(track.kind, font);
  const current = choices.find((i) => key(i) === key(track));
  const option = (i: Instrument) => (
    <option key={key(i)} value={key(i)}>
      {i.name}
    </option>
  );
  return (
    <select
      className="track-instrument"
      value={key(track)}
      onChange={(e) => {
        const next = choices.find((i) => key(i) === e.target.value);
        if (next) act.setInstrument(track.id, next, current?.name);
      }}
      title={
        track.kind === "drums"
          ? "Drum kit (heard with a SoundFont that has it; exported to MIDI)"
          : "Instrument (heard with a SoundFont; exported to MIDI)"
      }
    >
      {!current && (
        <option value={key(track)}>{instrumentName(track, font)}</option>
      )}
      {track.kind === "piano"
        ? groupByFamily(choices).map(({ family, instruments }) => (
            <optgroup key={family} label={family}>
              {instruments.map(option)}
            </optgroup>
          ))
        : choices.map(option)}
    </select>
  );
}

/** "C" at centre, otherwise how far left or right, e.g. "L 30", "R 100". */
export function panLabel(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  return amount === 0 ? "C" : `${pan < 0 ? "L" : "R"} ${amount}`;
}

/**
 * The active track's pan slider, at the cursor's bar: it sets the pan from the last change at or before that bar
 * (or the whole track, without changes) up to the next change. The button beside it starts a new pan at the
 * cursor's bar, or removes the change that starts there. Double-click centres it.
 */
function PanSlider({
  song,
  track,
  bar,
}: {
  song: Song;
  track: Track;
  bar: number;
}) {
  const pan = panAt(song, track.id, bar);
  const changes = panChanges(song, track.id);
  const from = panStart(song, track.id, bar);
  const until = changes.find((p) => p.bar > bar)?.bar;
  const bars =
    until === undefined
      ? `${from + 1}+`
      : until - 1 === from
        ? `${from + 1}`
        : `${from + 1}–${until}`;
  const span = !changes.length
    ? "the whole track"
    : until === undefined
      ? `bar ${from + 1} on`
      : `bar${until - 1 === from ? "" : "s"} ${bars}`;
  return (
    <div className="track-pan">
      <label
        title={`Pan for ${span}: where the track sits between the left and right speakers (double-click to centre)`}
      >
        <span className="muted">{changes.length ? `Pan ${bars}` : "Pan"}</span>
        <input
          type="range"
          min={-100}
          max={100}
          step={1}
          value={Math.round(pan * 100)}
          onChange={(e) => act.setPan(track.id, Number(e.target.value) / 100)}
          onDoubleClick={() => act.setPan(track.id, 0)}
          aria-valuetext={panLabel(pan)}
        />
        <output>{panLabel(pan)}</output>
      </label>
      {from === bar && bar > 0 ? (
        <button
          className="tab-btn"
          onClick={() => act.removePanChange(track.id, bar)}
          title={`Remove the pan change at bar ${bar + 1} (the pan before it carries on)`}
        >
          ×
        </button>
      ) : (
        bar > 0 && (
          <button
            className="tab-btn"
            onClick={() => act.addPanChange(track.id)}
            title={`Change the pan from bar ${bar + 1} (the cursor's bar) on`}
          >
            +
          </button>
        )
      )}
    </div>
  );
}

/** A track's mixer fader, shown on every track. Double-click returns it to full. */
function VolumeSlider({ track }: { track: Track }) {
  const percent = Math.round(track.volume * 100);
  return (
    <label
      className="track-volume"
      title="Volume (double-click for full)"
      onClick={(e) => e.stopPropagation()}
    >
      <span className="muted">Vol</span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        onChange={(e) => act.setVolume(track.id, Number(e.target.value) / 100)}
        onDoubleClick={() => act.setVolume(track.id, 1)}
        aria-label={`${track.name} volume`}
        aria-valuetext={`${percent}%`}
      />
      <output>{percent}%</output>
    </label>
  );
}

/** The song's tracks as a list: click to edit one; the active track shows its instrument and tuning controls. */
export function TrackList({ song, ed }: { song: Song; ed: EditorState }) {
  const tracks = sortedTracks(song);
  const font = useStore(sound).instruments;
  const [renaming, setRenaming] = useState<string | null>(null);
  const bar = meter(song).barAt(ed.cursor);
  const counts = new Map<string, number>();
  for (const n of Object.values(song.notes))
    counts.set(n.trackId, (counts.get(n.trackId) ?? 0) + 1);

  return (
    <aside className="tracklist" aria-label="Tracks">
      <div className="tracklist-head">
        <span>Tracks</span>
        <span className="muted">{tracks.length}</span>
      </div>
      <ul>
        {tracks.map((t) => {
          const active = t.id === ed.trackId;
          const muted = ed.mutedTracks.includes(t.id);
          const soloed = ed.soloTracks.includes(t.id);
          const silent = !act.isAudible(t.id, ed);
          const summary = [
            instrumentName(t, font),
            isStringed(t.kind) ? tuningLabel(t.kind, t.tuning) : null,
            panChanges(song, t.id).length
              ? `Pan ${panLabel(panAt(song, t.id, bar))} (changes by bar)`
              : t.pan !== 0
                ? `Pan ${panLabel(t.pan)}`
                : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li
              key={t.id}
              className={[
                "track-row",
                active ? "active" : "",
                muted ? "muted-track" : "",
                silent ? "silent-track" : "",
              ].join(" ")}
              onClick={() => act.selectTrack(t.id)}
            >
              <div className="track-line">
                <span
                  className={`tab-icon ${t.kind}`}
                  title={t.kind === "piano" ? familyOf(t.program) : undefined}
                >
                  {t.kind === "piano" && t.program >= 8
                    ? OTHER_INSTRUMENT_ICON
                    : ICONS[t.kind]}
                </span>
                {renaming === t.id ? (
                  <input
                    autoFocus
                    defaultValue={t.name}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      act.renameTrack(t.id, e.target.value);
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter")
                        (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <span
                    className="track-name"
                    onDoubleClick={() => setRenaming(t.id)}
                    title="Double-click to rename"
                  >
                    {t.name}
                  </span>
                )}
                <span
                  className="track-btns"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    className={muted ? "tab-btn on" : "tab-btn"}
                    onClick={() => act.toggleMute(t.id)}
                    title={muted ? "Unmute" : "Mute"}
                    aria-pressed={muted}
                  >
                    M
                  </button>
                  <button
                    className={soloed ? "tab-btn on solo" : "tab-btn"}
                    onClick={(e) => act.toggleSolo(t.id, e.altKey)}
                    title={
                      soloed
                        ? "Unsolo"
                        : "Solo: play only soloed tracks (Alt-click to solo just this one)"
                    }
                    aria-pressed={soloed}
                  >
                    S
                  </button>
                  {tracks.length > 1 && (
                    <button
                      className="tab-btn delete"
                      onClick={() => act.deleteTrack(t.id)}
                      title="Delete track (undoable)"
                    >
                      ×
                    </button>
                  )}
                </span>
              </div>
              {active ? (
                <div onClick={(e) => e.stopPropagation()}>
                  <div className="track-controls">
                    <InstrumentSelect track={t} font={font} />
                    {isStringed(t.kind) && <TuningPicker track={t} />}
                  </div>
                  <PanSlider song={song} track={t} bar={bar} />
                </div>
              ) : (
                <div className="track-sub muted">
                  {summary}
                  {counts.get(t.id)
                    ? ` · ${counts.get(t.id)} note${counts.get(t.id) === 1 ? "" : "s"}`
                    : ""}
                </div>
              )}
              <VolumeSlider track={t} />
            </li>
          );
        })}
      </ul>
      <AddTrackMenu />
      <Patterns song={song} ed={ed} />
    </aside>
  );
}

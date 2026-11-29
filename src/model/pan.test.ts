import { describe, expect, it } from "vitest";
import { exportMidi } from "../midi/export";
import { deleteBars, duplicateBars, insertBars, moveBars } from "./arrange";
import {
  deleteTrack,
  initDocument,
  setTrackPan,
  sortedTracks,
  addTrack,
} from "./commands";
import {
  addPanChange,
  panAt,
  panChanges,
  removePanChange,
  setPanAt,
} from "./pan";
import { openProjectOps, parseProject, serializeProject } from "./project";
import { DocumentStore } from "./store";
import type { Song } from "./types";

function setup() {
  const s = new DocumentStore({ actor: "a" });
  s.transact(initDocument(s.getSong()), { undoable: false });
  const track = sortedTracks(s.getSong())[0].id;
  return { s, track };
}

/** A track's pan at bars 0..count-1, as percentages. */
const pans = (song: Song, track: string, count = 8) =>
  Array.from({ length: count }, (_, b) =>
    Math.round(panAt(song, track, b) * 100),
  );

/** Track pans hard left from bar 2 and centre again from bar 4 (bars counted from 0). */
function withChanges() {
  const { s, track } = setup();
  s.transact(setTrackPan(track, 0.5));
  s.transact(addPanChange(s.getSong(), track, 2));
  s.transact(setPanAt(s.getSong(), track, 2, -1));
  s.transact(addPanChange(s.getSong(), track, 4));
  s.transact(setPanAt(s.getSong(), track, 4, 0));
  return { s, track };
}

describe("pan by bar", () => {
  it("holds each change until the next", () => {
    const { s, track } = withChanges();
    expect(pans(s.getSong(), track)).toEqual([50, 50, -100, -100, 0, 0, 0, 0]);
  });

  it("starts a change at the pan already playing, and edits the change a bar falls under", () => {
    const { s, track } = withChanges();
    s.transact(addPanChange(s.getSong(), track, 3));
    expect(pans(s.getSong(), track)).toEqual([50, 50, -100, -100, 0, 0, 0, 0]);
    s.transact(setPanAt(s.getSong(), track, 3, 1));
    expect(pans(s.getSong(), track)).toEqual([50, 50, -100, 100, 0, 0, 0, 0]);
    s.transact(setPanAt(s.getSong(), track, 1, 0));
    expect(pans(s.getSong(), track)).toEqual([0, 0, -100, 100, 0, 0, 0, 0]);
  });

  it("removing a change carries on the pan before it, and undo brings it back", () => {
    const { s, track } = withChanges();
    s.transact(removePanChange(s.getSong(), track, 2));
    expect(pans(s.getSong(), track)).toEqual([50, 50, 50, 50, 0, 0, 0, 0]);
    s.undo();
    expect(pans(s.getSong(), track)).toEqual([50, 50, -100, -100, 0, 0, 0, 0]);
  });

  it("moves changes with their bars", () => {
    const { s, track } = withChanges();
    s.transact(insertBars(s.getSong(), 1, 2));
    expect(pans(s.getSong(), track)).toEqual([
      50, 50, 50, 50, -100, -100, 0, 0,
    ]);
    s.undo();
    s.transact(moveBars(s.getSong(), { first: 2, count: 1 }, 0));
    expect(pans(s.getSong(), track)).toEqual([-100, 50, 50, -100, 0, 0, 0, 0]);
    s.undo();
    s.transact(duplicateBars(s.getSong(), { first: 2, count: 2 }));
    expect(pans(s.getSong(), track)).toEqual([
      50, 50, -100, -100, -100, -100, 0, 0,
    ]);
  });

  it("deleting the bars a change was in keeps later bars at the pan they had", () => {
    const { s, track } = withChanges();
    s.transact(deleteBars(s.getSong(), { first: 1, count: 2 }));
    expect(pans(s.getSong(), track)).toEqual([50, -100, 0, 0, 0, 0, 0, 0]);
  });

  it("goes with its track", () => {
    const { s, track } = withChanges();
    const other = addTrack(s.getSong(), "bass");
    s.transact(other.ops);
    s.transact(deleteTrack(s.getSong(), track));
    expect(Object.keys(s.getSong().pans)).toEqual([]);
  });

  it("round-trips through project files", () => {
    const { s, track } = withChanges();
    const dst = setup().s;
    const { ops, firstTrackId } = openProjectOps(
      dst.getSong(),
      parseProject(serializeProject(s.getSong())),
    );
    dst.transact(ops);
    expect(firstTrackId).not.toBe(track);
    expect(pans(dst.getSong(), firstTrackId)).toEqual([
      50, 50, -100, -100, 0, 0, 0, 0,
    ]);
    expect(panChanges(dst.getSong(), firstTrackId)).toHaveLength(2);
  });

  it("is exported to MIDI as pan controller changes at the start of each bar", () => {
    const { s } = withChanges();
    const bytes = Array.from(exportMidi(s.getSong()));
    const pans: number[] = [];
    for (let i = 0; i + 2 < bytes.length; i++) {
      if ((bytes[i] & 0xf0) === 0xb0 && bytes[i + 1] === 10)
        pans.push(bytes[i + 2]);
    }
    expect(pans).toEqual([96, 0, 64]);
  });
});

import { describe, expect, it } from "vitest";
import { addNote, initDocument, sortedTracks } from "../model/commands";
import { DocumentStore } from "../model/store";
import { describeLoop, loopRange } from "./loop";

/** 4/4 at PPQ 480: one bar is 1920 ticks. */
const BAR = 1920;

/** A guitar track with notes starting in bars 1 and 3 (indexes 0 and 2); the second rings into bar 4. */
function setup() {
  const s = new DocumentStore({ actor: "a" });
  s.transact(initDocument(s.getSong()), { undoable: false });
  const trackId = sortedTracks(s.getSong())[0].id;
  const ids = [
    [0, 480],
    [2 * BAR + 1440, 960],
  ].map(([start, duration]) => {
    const { ops, id } = addNote(s.getSong(), {
      trackId,
      string: 0,
      fret: 3,
      start,
      duration,
      velocity: 96,
    });
    s.transact(ops);
    return id;
  });
  return { song: s.getSong(), ids, trackId };
}

const none = { blocks: [], anchor: null, focus: null };

describe("loopRange", () => {
  it("loops the whole song when nothing is selected", () => {
    const { song } = setup();
    const range = loopRange(song, {
      view: "edit",
      selection: [],
      arrSel: none,
    });
    expect(range).toEqual({ start: 0, end: 4 * BAR });
    expect(describeLoop(song, range!)).toBe("bars 1–4");
  });

  it("loops the whole bars the selected notes span, including where they ring on to", () => {
    const { song, ids } = setup();
    expect(
      loopRange(song, { view: "edit", selection: [ids[0]], arrSel: none }),
    ).toEqual({ start: 0, end: BAR });
    expect(
      loopRange(song, { view: "edit", selection: [ids[1]], arrSel: none }),
    ).toEqual({ start: 2 * BAR, end: 4 * BAR });
  });

  it("loops the bars the selected blocks span in the arrangement", () => {
    const { song, trackId } = setup();
    const range = loopRange(song, {
      view: "arrange",
      selection: [],
      arrSel: {
        blocks: [
          { trackId, bar: 5 },
          { trackId, bar: 3 },
        ],
        anchor: null,
        focus: null,
      },
    });
    expect(range).toEqual({ start: 3 * BAR, end: 6 * BAR });
    expect(describeLoop(song, range!)).toBe("bars 4–6");
  });

  it("has nothing to loop in an empty song", () => {
    const s = new DocumentStore({ actor: "a" });
    s.transact(initDocument(s.getSong()), { undoable: false });
    expect(
      loopRange(s.getSong(), { view: "edit", selection: [], arrSel: none }),
    ).toBeNull();
  });
});

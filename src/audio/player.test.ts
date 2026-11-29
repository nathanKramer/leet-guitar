import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addNote, initDocument, sortedTracks } from "../model/commands";
import { DocumentStore } from "../model/store";
import type { SoundEngine } from "./engine";

const clock = { currentTime: 0 };
vi.mock("./context", () => ({ audio: () => ({ ctx: clock }) }));
const { Player } = await import("./player");

/** 4/4 at 120 BPM: a bar is 1920 ticks and lasts 2 s. */
const BAR = 1920;

/** A song with a two-bar note at the start of each of bars 1–3 (indexes 0–2), each on its own string. */
function song() {
  const s = new DocumentStore({ actor: "a" });
  s.transact(initDocument(s.getSong()), { undoable: false });
  const trackId = sortedTracks(s.getSong())[0].id;
  for (let b = 0; b < 3; b++)
    s.transact(
      addNote(s.getSong(), {
        trackId,
        string: 5 - b,
        fret: b,
        start: b * BAR,
        duration: 2 * BAR,
        velocity: 96,
      }).ops,
    );
  return { ...s.getSong(), meta: { ...s.getSong().meta, bpm: 120 } };
}

function engine() {
  const played: { pitch: number; when: number; duration: number }[] = [];
  const e: SoundEngine = {
    prepare: () => {},
    playNote: (_t, pitch, when, duration) =>
      played.push({ pitch, when, duration }),
    preview: () => {},
    mix: () => {},
    schedulePan: () => {},
    stopAll: () => {},
    dispose: () => {},
  };
  return { e, played };
}

/** Let audio time and timers run on together, in small steps. */
function run(seconds: number) {
  for (let t = 0; t < seconds; t += 0.01) {
    clock.currentTime += 0.01;
    vi.advanceTimersByTime(10);
  }
}

beforeEach(() => {
  clock.currentTime = 0;
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) =>
    setTimeout(cb, 16),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Player", () => {
  it("plays to the end once without a loop", async () => {
    const { e, played } = engine();
    const onEnd = vi.fn();
    const p = new Player(e);
    await p.play(
      song(),
      0,
      () => false,
      () => {},
      onEnd,
    );
    run(9);
    expect(played.map((n) => n.when - played[0].when)).toEqual([0, 2, 4]);
    expect(played.map((n) => n.duration)).toEqual([4, 4, 4]);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("repeats the loop until stopped, cutting notes off at the loop's end", async () => {
    const { e, played } = engine();
    const onEnd = vi.fn();
    const ticks: number[] = [];
    const p = new Player(e);
    // Loop bars 1–2, starting partway into bar 2.
    await p.play(
      song(),
      BAR + 960,
      () => false,
      (t) => ticks.push(t),
      onEnd,
      { loop: { start: 0, end: 2 * BAR } },
    );
    run(7);
    p.stop();
    // Starts mid bar 2, so bar 2's note (begun before) isn't played. Half a bar later the loop goes back to bar 1.
    const first = played[0];
    expect(first.when - clock.currentTime).toBeCloseTo(1 + 0.08 - 7, 1);
    expect(
      played.map((n) => [n.pitch === first.pitch ? 0 : 1, n.when - first.when]),
    ).toEqual([
      [0, 0],
      [1, 2],
      [0, 4],
      [1, 6],
    ]);
    // Bar 1's note is two bars long, but the loop is too: bar 2's note is cut at the loop's end.
    expect(played.map((n) => n.duration)).toEqual([4, 2, 4, 2]);
    expect(onEnd).not.toHaveBeenCalled();
    expect(Math.max(...ticks)).toBeLessThanOrEqual(2 * BAR);
    expect(ticks.some((t, i) => i > 0 && t < ticks[i - 1])).toBe(true); // wrapped back
  });
});

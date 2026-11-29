/**
 * Pan by bar. A track's first bar takes its pan from the track; any later bar can change it, and a change holds
 * until the track's next one (like a time signature change, but per track).
 */
import type { Op } from "./crdt";
import { clampPan } from "./materialize";
import type { ID, PanChange, Song } from "./types";

/** The CRDT id of a track's pan change at a bar (one record per track and bar, so concurrent edits converge). */
export const panChangeId = (trackId: ID, bar: number) =>
  `${trackId}@bar-${bar}`;

/** A track's pan changes, in bar order. */
export function panChanges(song: Pick<Song, "pans">, trackId: ID): PanChange[] {
  return Object.values(song.pans ?? {})
    .filter((p) => p.trackId === trackId)
    .sort((a, b) => a.bar - b.bar);
}

/** The pan change in force at `bar`, or null in the stretch before the track's first change. */
function changeAt(
  song: Pick<Song, "pans">,
  trackId: ID,
  bar: number,
): PanChange | null {
  let found: PanChange | null = null;
  for (const p of Object.values(song.pans ?? {})) {
    if (p.trackId === trackId && p.bar <= bar && (!found || p.bar > found.bar))
      found = p;
  }
  return found;
}

/** A track's pan at a bar. */
export function panAt(
  song: Pick<Song, "tracks" | "pans">,
  trackId: ID,
  bar: number,
): number {
  return changeAt(song, trackId, bar)?.pan ?? song.tracks[trackId]?.pan ?? 0;
}

/** The bar where the pan in force at `bar` starts: a change's bar, or 0. */
export function panStart(
  song: Pick<Song, "pans">,
  trackId: ID,
  bar: number,
): number {
  return changeAt(song, trackId, bar)?.bar ?? 0;
}

/** Whether a track is ever off centre. */
export function everPanned(
  song: Pick<Song, "pans">,
  track: { id: ID; pan: number },
): boolean {
  return track.pan !== 0 || panChanges(song, track.id).some((p) => p.pan !== 0);
}

/** Set the pan in force at `bar`: the change it falls under, or the track's own pan before any change. */
export function setPanAt(
  song: Song,
  trackId: ID,
  bar: number,
  pan: number,
): Op[] {
  const change = changeAt(song, trackId, bar);
  const patch = { pan: clampPan(pan) };
  return change
    ? [
        {
          t: "patch",
          coll: "pans",
          id: panChangeId(trackId, change.bar),
          patch,
        },
      ]
    : [{ t: "patch", coll: "tracks", id: trackId, patch }];
}

/** Start a new pan at `bar` (1 or later), at the pan already playing there so nothing sounds different yet. */
export function addPanChange(song: Song, trackId: ID, bar: number): Op[] {
  if (bar < 1 || panStart(song, trackId, bar) === bar) return [];
  return [
    {
      t: "put",
      coll: "pans",
      id: panChangeId(trackId, bar),
      value: { trackId, bar, pan: panAt(song, trackId, bar) },
    },
  ];
}

/** Remove the pan change at `bar`; the pan before it carries on. */
export function removePanChange(song: Song, trackId: ID, bar: number): Op[] {
  const id = panChangeId(trackId, bar);
  return song.pans[id] ? [{ t: "del", coll: "pans", id }] : [];
}

/** Ops that delete all of a track's pan changes. */
export function deletePanChanges(song: Song, trackId: ID): Op[] {
  return panChanges(song, trackId).map((p): Op => ({
    t: "del",
    coll: "pans",
    id: panChangeId(trackId, p.bar),
  }));
}

/** The last bar any pan change is at (0 if none). */
export function lastPanBar(song: Pick<Song, "pans">): number {
  return Object.values(song.pans ?? {}).reduce((m, p) => Math.max(m, p.bar), 0);
}

/**
 * Ops that move pan changes along with rearranged bars: `place` says which bars bar `b` ends up in (none, one,
 * or several copies), up to bar `horizon`, past which nothing changes. Bars nothing lands in (inserted ones) carry
 * on the pan before them. A change is kept wherever its bar lands, and one is added wherever the pan now differs
 * from the bar before (say, after deleting the bars a change was in).
 */
export function rearrangePans(
  song: Song,
  place: (bar: number) => number[],
  horizon: number,
): Op[] {
  const ops: Op[] = [];
  const want = new Map<ID, PanChange>();
  const touched = new Set(Object.values(song.pans).map((p) => p.trackId));
  for (const trackId of touched) {
    if (!song.tracks[trackId]) continue;
    const slots: ({ pan: number; mark: boolean } | undefined)[] = [];
    for (let b = 0; b <= horizon; b++) {
      for (const t of place(b))
        slots[t] = {
          pan: panAt(song, trackId, b),
          mark: b > 0 && panStart(song, trackId, b) === b,
        };
    }
    for (let b = 0; b < slots.length; b++) {
      const prev = b
        ? slots[b - 1]!
        : { pan: song.tracks[trackId].pan, mark: false };
      slots[b] ??= { pan: prev.pan, mark: false };
      if (b === 0) {
        if (slots[0]!.pan !== song.tracks[trackId].pan) {
          ops.push({
            t: "patch",
            coll: "tracks",
            id: trackId,
            patch: { pan: slots[0]!.pan },
          });
        }
      } else if (slots[b]!.mark || slots[b]!.pan !== prev.pan) {
        want.set(panChangeId(trackId, b), {
          trackId,
          bar: b,
          pan: slots[b]!.pan,
        });
      }
    }
  }
  for (const id of Object.keys(song.pans))
    if (!want.has(id)) ops.push({ t: "del", coll: "pans", id });
  for (const [id, p] of want) {
    const old = song.pans[id];
    if (!old || old.pan !== p.pan)
      ops.push({ t: "put", coll: "pans", id, value: { ...p } });
  }
  return ops;
}

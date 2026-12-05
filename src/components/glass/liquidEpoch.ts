import { useSyncExternalStore } from 'react';
import { log } from '../../data/applog';

// Real iOS Liquid Glass everywhere (material 'liquid', Tyson 05/12: "use the dock's glass on everything").
// The bug that made us drop it on 20/11: iOS does not draw a glass view that was created while one of its parents was
// see-through (a tab or page fading in, the player covering the screen, the app coming back) and never draws it later.
// This time every Liquid Glass view is simply re-created (React key) a moment after each of those moments has settled,
// when everything above it is fully opaque again: App.tsx calls bumpLiquid on tab switch, page push / pop, player close,
// app return and rotation. Re-creating ~30 small native views is cheap.
let epoch = 0;
const subs = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function bumpLiquid(reason: string, delayMs = 0) {
  const old = timers.get(reason);
  if (old) clearTimeout(old);
  timers.set(
    reason,
    setTimeout(() => {
      timers.delete(reason);
      epoch += 1;
      // in the app's own Log (Settings → Log) too, so a report of black glass can be matched to the last rebuild
      log('ui', `kính iOS: dựng lại #${epoch} (${reason})`);
      subs.forEach((f) => f());
    }, delayMs)
  );
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const get = () => epoch;
export const useLiquidEpoch = () => useSyncExternalStore(subscribe, get, get);

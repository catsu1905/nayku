// Tiny emitter: the dock tells Home that its tab was pressed while Home was already open (scroll to top, like iOS apps do)
const subs = new Set<() => void>();
export function emitHomeReselect() {
  subs.forEach((f) => f());
}
export function onHomeReselect(f: () => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

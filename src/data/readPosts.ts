import { useEffect, useState } from 'react';
import { kvGet, kvSet } from './db';

// Posts the user has opened (the ticket is shown torn). Kept on this device only; the newest MAX ids are kept
const KEY = 'posts-read';
const MAX = 600;

let ids: Set<string> | null = null;
const subs = new Set<() => void>();

function load(): Set<string> {
  if (!ids) ids = new Set(kvGet<string[]>(KEY) ?? []);
  return ids;
}

export const isPostRead = (id: string) => load().has(id);

export function markPostRead(id: string) {
  const s = load();
  if (s.has(id)) return;
  s.add(id);
  let list = [...s];
  if (list.length > MAX) {
    list = list.slice(list.length - MAX);
    ids = new Set(list);
  }
  kvSet(KEY, list);
  subs.forEach((f) => f());
}

export function usePostRead(id: string) {
  const [read, setRead] = useState(() => isPostRead(id));
  useEffect(() => {
    const f = () => setRead(isPostRead(id));
    subs.add(f);
    f();
    return () => {
      subs.delete(f);
    };
  }, [id]);
  return read;
}

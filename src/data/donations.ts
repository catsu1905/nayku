// Funding progress + public donation statement (04/12). Read-only: the app never writes to these tables
// (supabase/014_donations.sql; rows are added by the admin).
import { cacheGet, cacheSet } from './db';

const sb = () => (require('../backend/supabase') as typeof import('../backend/supabase')).supabase;

export interface Milestone {
  id: number;
  sort: number;
  amountUsd: number;
  titleEn: string;
  titleVi: string;
  noteEn?: string;
  noteVi?: string;
  reachedAt?: string;
}

export interface Donation {
  id: number;
  receivedOn?: string; // YYYY-MM-DD; left empty when the maintainer does not record the date
  amountUsd: number;
  originalAmount?: number;
  originalCurrency?: string;
  fxRate?: number; // original currency units per 1 USD on receivedOn
  channel: string;
  donorName: string;
  message?: string;
}

export interface TopDonor {
  name: string;
  totalUsd: number;
}

export interface Funding {
  milestones: Milestone[];
  donations: Donation[];
  totalUsd: number;
  top: TopDonor[];
}

const CACHE_KEY = 'funding-cache';

export function readFundingCache(): Funding | null {
  return cacheGet<Funding>(CACHE_KEY)?.value ?? null;
}

const num = (v: unknown): number => Number(v);
const opt = <T,>(v: T | null | undefined): T | undefined => (v == null ? undefined : v);

function build(milestones: Milestone[], donations: Donation[]): Funding {
  const cents = donations.reduce((s, d) => s + Math.round(d.amountUsd * 100), 0);
  const byName = new Map<string, TopDonor & { cents: number }>();
  for (const d of donations) {
    const key = d.donorName.trim().toLowerCase();
    if (key === 'anonymous') continue; // different people: counted in the total and the statement, not ranked as one donor
    const prev = byName.get(key);
    if (prev) prev.cents += Math.round(d.amountUsd * 100);
    else byName.set(key, { name: d.donorName.trim(), totalUsd: 0, cents: Math.round(d.amountUsd * 100) });
  }
  const top = [...byName.values()]
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 10)
    .map((x) => ({ name: x.name, totalUsd: x.cents / 100 }));
  return { milestones, donations, totalUsd: cents / 100, top };
}

// One call per table. Throws on a network/permission error so the screen can keep the cache and show a failed flag
export async function fetchFunding(): Promise<Funding> {
  const [m, d] = await Promise.all([
    sb().from('donation_milestones').select('*').order('sort', { ascending: true }),
    sb().from('donations').select('*').order('received_on', { ascending: false, nullsFirst: false }).order('id', { ascending: false }),
  ]);
  if (m.error) throw m.error;
  if (d.error) throw d.error;
  const milestones: Milestone[] = (m.data ?? []).map((r: any) => ({
    id: num(r.id),
    sort: num(r.sort),
    amountUsd: num(r.amount_usd),
    titleEn: r.title_en,
    titleVi: r.title_vi,
    noteEn: opt(r.note_en),
    noteVi: opt(r.note_vi),
    reachedAt: opt(r.reached_at),
  }));
  const donations: Donation[] = (d.data ?? []).map((r: any) => ({
    id: num(r.id),
    receivedOn: opt(r.received_on),
    amountUsd: num(r.amount_usd),
    originalAmount: r.original_amount == null ? undefined : num(r.original_amount),
    originalCurrency: opt(r.original_currency),
    fxRate: r.fx_rate == null ? undefined : num(r.fx_rate),
    channel: r.channel,
    donorName: r.donor_name,
    message: opt(r.message),
  }));
  const funding = build(milestones, donations);
  cacheSet(CACHE_KEY, funding); // cacheSet, not kvSet: only this screen reads it, no need to wake every DB listener
  return funding;
}

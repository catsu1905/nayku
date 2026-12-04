-- Public funding progress for ZYX (applied 04/12): milestones and a public donation statement.
-- Everyone can read; nobody can write from the app. Rows are added by the maintainer with admin access.
-- Amounts are in USD; a donation in another currency keeps its original amount and the rate of that day.
create table public.donation_milestones (
  id bigint generated always as identity primary key,
  sort int not null default 0,
  amount_usd numeric(10,2) not null check (amount_usd > 0),
  title_en text not null,
  title_vi text not null,
  note_en text,
  note_vi text,
  reached_at date,
  created_at timestamptz not null default now()
);

create table public.donations (
  id bigint generated always as identity primary key,
  received_on date not null,
  amount_usd numeric(10,2) not null check (amount_usd > 0),
  original_amount numeric(14,2),
  original_currency text check (original_currency ~ '^[A-Z]{3}$'),
  fx_rate numeric(14,4), -- original currency units per 1 USD on received_on
  channel text not null check (channel in ('vietqr', 'paypal', 'kofi', 'other')),
  donor_name text not null default 'Anonymous' check (char_length(donor_name) between 1 and 60),
  message text check (char_length(message) <= 280),
  created_at timestamptz not null default now()
);
create index donations_received_on_idx on public.donations (received_on desc, id desc);

alter table public.donation_milestones enable row level security;
alter table public.donations enable row level security;
create policy "milestones are public" on public.donation_milestones for select to anon, authenticated using (true);
create policy "donations are public" on public.donations for select to anon, authenticated using (true);
revoke insert, update, delete on public.donation_milestones, public.donations from anon, authenticated;
grant select on public.donation_milestones, public.donations to anon, authenticated;

insert into public.donation_milestones (sort, amount_usd, title_en, title_vi, note_en, note_vi) values
  (1, 99, 'ZYX on the App Store', 'ZYX lên App Store', 'Pays for the Apple Developer membership (one year).', 'Trả phí tài khoản Apple Developer (một năm).'),
  (2, 1000, 'Big goal: $1,000', 'Mục tiêu lớn: $1.000', null, null);

-- 05/12: the receive date is optional (the maintainer may leave it out)
alter table public.donations alter column received_on drop not null;

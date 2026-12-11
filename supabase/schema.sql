create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  merchant text not null check (char_length(trim(merchant)) > 0),
  date date not null,
  currency char(3) not null default 'USD',
  category text not null,
  items jsonb not null default '[]'::jsonb,
  total numeric(12, 2) not null check (total >= 0),
  confidence text not null check (confidence in ('high', 'medium', 'low')),
  source text not null default 'ai' check (source in ('ai', 'demo', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expenses_created_at_idx
  on public.expenses (created_at desc);

alter table public.expenses enable row level security;

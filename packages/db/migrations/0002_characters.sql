create table if not exists characters (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  character jsonb not null,
  snapshot_key text,
  snapshot_status text not null default 'none',
  snapshot_error text,
  source text not null default 'manual',
  source_project_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists characters_created_idx on characters(created_at desc);

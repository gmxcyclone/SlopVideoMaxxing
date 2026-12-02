create extension if not exists pgcrypto;

create table if not exists style_profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  renderer text not null,
  profile jsonb not null,
  reference_video_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references style_profiles(id),
  title text not null,
  topic text not null,
  status text not null default 'draft',
  current_version_id uuid,
  cost_usd numeric(10,4) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  n integer not null,
  script jsonb,
  shotlist jsonb,
  note text,
  parent_version_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists project_versions_project_idx on project_versions(project_id, n);

create table if not exists renders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  version_id uuid not null references project_versions(id),
  status text not null default 'queued',
  renderer text not null,
  voice_provider text,
  mp4_key text,
  duration_s real,
  cost_usd numeric(10,4) not null default 0,
  report jsonb,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists renders_project_idx on renders(project_id, created_at desc);

create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  project_id uuid,
  version_id uuid,
  render_id uuid,
  status text not null default 'queued',
  progress real not null default 0,
  message text,
  error text,
  input jsonb,
  result jsonb,
  cost_usd numeric(10,4) not null default 0,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists jobs_status_idx on jobs(status, created_at desc);
create index if not exists jobs_project_idx on jobs(project_id, created_at desc);

create table if not exists cost_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid,
  job_id uuid,
  provider text not null,
  kind text not null,
  units real not null,
  unit_label text not null,
  usd numeric(10,5) not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists cost_events_created_idx on cost_events(created_at desc);

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

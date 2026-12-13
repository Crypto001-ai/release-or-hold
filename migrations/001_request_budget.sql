create table if not exists request_budget (
  bucket text primary key,
  window_start timestamptz not null,
  hits integer not null
);

create table if not exists sales (
  id text primary key,
  vendor_name text not null,
  vendor_wallet text not null,
  token text not null,
  mint text not null,
  ngn_amount text not null,
  token_amount text not null,
  street_rate text not null,
  buffer_pct double precision not null,
  reference_key text not null,
  started_at bigint not null,
  expires_at bigint not null,
  status text not null,
  paid_signature text,
  paid_at bigint
);

-- ConnectUs veri modeli: iddia (profil) → kanıt (belge) → doğrulama (tutarlılık + operatör).
-- Kurulum: npm run db:schema   ({{EMBED_DIM}} betik tarafından EMBED_DIM ile değiştirilir)
-- Tekrar çalıştırmak güvenli (if not exists). Sıfırlamak için: npm run db:schema -- --reset

create extension if not exists vector;
create extension if not exists pgcrypto;

-- Firmalar: bir firma hem üretici hem alıcı olabilir
create table if not exists organizations (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  tax_no          text,
  city            text,
  district        text,
  kind            text not null check (kind in ('uretici', 'alici', 'ikisi')),
  identity_status text not null default 'beyan' check (identity_status in ('beyan', 'dogrulandi')),
  persona         text,                    -- demo kişisi: 'ayse', 'kerem' ...
  is_demo         boolean not null default true,
  created_at      timestamptz not null default now()
);

-- Üretici profili: alanlar iddiadır; belgelerle kanıtlanır
create table if not exists manufacturer_profiles (
  org_id       uuid primary key references organizations(id) on delete cascade,
  fields       jsonb not null default '{}',  -- aylik_kapasite, moq, termin_gun, calisan_sayisi, makine_parki, sertifikalar, ihracat_ulkeleri, reddedilen_isler
  narrative    text,
  embedding    vector({{EMBED_DIM}}),
  trust_score  integer not null default 0,
  published    boolean not null default false,
  demo_offer   jsonb,                        -- yalnızca tohum: talebe uyarsa eklenen örnek teklif
  updated_at   timestamptz not null default now()
);

create table if not exists products (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  description   text not null,
  hs6           text,
  hs_confidence real,
  confirmed     boolean not null default false,
  created_at    timestamptz not null default now()
);

-- HS 6 hane alt tablosu (fasıl 50-63)
create table if not exists hs_codes (
  code           text primary key check (code ~ '^[0-9]{6}$'),
  chapter        text generated always as (substr(code, 1, 2)) stored,
  description_tr text not null,
  embedding      vector({{EMBED_DIM}})
);

create table if not exists documents (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  storage_path  text not null,
  declared_type text,
  extract       jsonb,
  consistency   jsonb,
  status        text not null default 'beklemede' check (status in ('beklemede', 'ai_kontrol', 'onayli', 'red')),
  created_at    timestamptz not null default now()
);

create table if not exists discovery_sessions (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  messages   jsonb not null default '[]',
  state      jsonb not null default '{}',
  status     text not null default 'acik' check (status in ('acik', 'bitti')),
  summary    jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Alıcı talebi (RFQ)
create table if not exists rfqs (
  id            uuid primary key default gen_random_uuid(),
  buyer_org_id  uuid references organizations(id) on delete set null,
  raw_text      text not null,
  structured    jsonb not null,
  hs_candidates jsonb,
  embedding     vector({{EMBED_DIM}}),
  anonymous     boolean not null default true,
  created_at    timestamptz not null default now()
);

-- Eşleşmeler ve elenenler (elenen satırda rejected = true ve nedenleri)
create table if not exists matches (
  id                  uuid primary key default gen_random_uuid(),
  rfq_id              uuid not null references rfqs(id) on delete cascade,
  manufacturer_org_id uuid not null references organizations(id) on delete cascade,
  score               real,
  components          jsonb,
  reasons             jsonb,
  rejected            boolean not null default false,
  reject_reasons      jsonb,
  created_at          timestamptz not null default now(),
  unique (rfq_id, manufacturer_org_id)
);

create table if not exists offers (
  id                  uuid primary key default gen_random_uuid(),
  rfq_id              uuid not null references rfqs(id) on delete cascade,
  manufacturer_org_id uuid not null references organizations(id) on delete cascade,
  unit_price_try      numeric(12, 2) not null,
  lead_time_days      integer not null,
  note                text,
  status              text not null default 'gonderildi',
  created_at          timestamptz not null default now()
);

create table if not exists badges (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  kind               text not null,
  source_document_id uuid references documents(id) on delete set null,
  valid_until        date,
  created_at         timestamptz not null default now()
);

-- Her model çağrısı: şeffaflık paneli ve birim ekonomi
create table if not exists llm_calls (
  id             bigserial primary key,
  created_at     timestamptz not null default now(),
  task           text not null,
  model          text not null,
  fallback_used  boolean not null default false,
  prompt_version text,
  ok             boolean not null,
  error          text,
  input_tokens   integer,
  output_tokens  integer,
  latency_ms     integer,
  cost_usd       numeric(12, 6),
  input          jsonb,
  output         jsonb,
  tool_calls     jsonb,
  ref_id         text
);

create index if not exists hs_codes_embedding_idx on hs_codes using hnsw (embedding vector_cosine_ops);
create index if not exists manufacturer_profiles_embedding_idx on manufacturer_profiles using hnsw (embedding vector_cosine_ops);
create index if not exists llm_calls_created_idx on llm_calls (created_at desc);
create index if not exists matches_rfq_idx on matches (rfq_id);
create index if not exists offers_rfq_idx on offers (rfq_id);

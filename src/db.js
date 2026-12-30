// Small database layer. `query` runs one statement, `tx` runs several as one unit.
const SCHEMA = `
create table if not exists settings (key text primary key, value jsonb not null);
create table if not exists members (
  id serial primary key,
  customer_id text unique not null,
  name text not null default '',
  email text not null default '',
  phone text not null default '',
  code text unique not null,
  discount_id text,
  discount_error text,
  avatar text,
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table members add column if not exists old_friends int not null default 0;
-- none: no welcome email. waiting, sending, sent, failed, no_email: where the welcome email is.
alter table members add column if not exists mail_state text not null default 'none';
alter table members add column if not exists mail_tries int not null default 0;
alter table members add column if not exists mail_error text;
create table if not exists codes (code text primary key, member_id int not null references members(id), created_at timestamptz not null default now());
create table if not exists ledger (
  id serial primary key,
  member_id int not null references members(id),
  kind text not null,
  points int not null,
  ref text unique,
  order_id text,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists ledger_member on ledger(member_id);
create index if not exists ledger_order on ledger(order_id);
create table if not exists orders (
  order_id text primary key,
  name text not null default '',
  customer_id text,
  referrer_id int references members(id),
  code text,
  lines jsonb not null default '[]',
  old_refunds jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create table if not exists products (
  product_id text primary key,
  title text not null,
  image text,
  price int not null default 0,
  points int,
  active boolean not null default true
);
create table if not exists tiers (
  id serial primary key,
  points int not null,
  title text not null,
  active boolean not null default true
);
create table if not exists redemptions (
  id serial primary key,
  member_id int not null references members(id),
  tier_id int references tiers(id) on delete set null,
  title text not null,
  points int not null,
  spent int not null default 0,
  phone text not null default '',
  address text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create table if not exists events (
  id text primary key,
  topic text not null,
  payload jsonb not null,
  attempts int not null default 0,
  done boolean not null default false,
  error text,
  created_at timestamptz not null default now()
);
`;

export const DEFAULTS = {
  discount_percent: 5,
  points_percent: 10,
  once_per_customer: true,
  redeem_mode: 'spend',
};

const TIERS = [
  [2500, 'Elvea Aura Serum (Free)'],
  [8500, 'Elvea Skincare Bundle (Free)'],
  [15000, 'Rs 15,000 Cash Prize'],
  [30000, 'Microwave'],
  [35000, 'LED TV'],
  [45000, 'Android Phone'],
];

const setup = async (db) => {
  await db.exec(SCHEMA);
  for (const [key, value] of Object.entries(DEFAULTS)) {
    await db.query('insert into settings(key,value) values($1,$2::jsonb) on conflict do nothing', [key, JSON.stringify(value)]);
  }
  // Prizes are added once. Later the admin owns the list, even if it is empty.
  const seeded = await db.query("insert into settings(key,value) values('tiers_seeded','true'::jsonb) on conflict do nothing returning key");
  if (seeded.length) for (const t of TIERS) await db.query('insert into tiers(points,title) values($1,$2)', t);
  return db;
};

export const openPostgres = async (url) => {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  pool.on('error', (e) => console.error('Database connection lost:', e.message));
  const wrap = (c) => ({ query: async (sql, args = []) => (await c.query(sql, args)).rows });
  return setup({
    ...wrap(pool),
    exec: (sql) => pool.query(sql),
    tx: async (fn) => {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const out = await fn(wrap(c));
        await c.query('commit');
        return out;
      } catch (e) {
        await c.query('rollback').catch(() => {});
        throw e;
      } finally { c.release(); }
    },
    close: () => pool.end(),
  });
};

// In-memory Postgres for tests and local previews.
export const openMemory = async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite();
  const wrap = (c) => ({ query: async (sql, args = []) => (await c.query(sql, args)).rows });
  return setup({ ...wrap(lite), exec: (sql) => lite.exec(sql), tx: (fn) => lite.transaction((t) => fn(wrap(t))), close: () => lite.close() });
};

/**
 * Bewaakt dat database/schema-post-v2.sql volledig en actueel is.
 *
 *   npm run db:check                 bouwt een lege database op uit het schema en past
 *                                    daarna alle migraties toe: die mogen niets meer
 *                                    veranderen, anders ontbreekt er iets in het schema.
 *   npm run db:check -- live.json    vergelijkt ook met de echte database; zie
 *                                    database/schema-inventory.sql.
 *
 * Draait volledig lokaal in PGlite (Postgres in Node), zonder verbinding met Supabase.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const DATABASE_DIR = new URL('../../database/', import.meta.url);
const read = (file) => readFileSync(new URL(file, DATABASE_DIR), 'utf8').replace(/\r\n/g, '\n');

/** Het minimum dat Supabase zelf al voorziet in een nieuw project. */
const SUPABASE_BASE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES    TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email varchar, email_confirmed_at timestamptz,
  banned_until timestamptz, raw_user_meta_data jsonb, created_at timestamptz DEFAULT now(),
  last_sign_in_at timestamptz);
CREATE TABLE auth.identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id),
  provider text, identity_data jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY, name text, public boolean DEFAULT false,
  file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text,
  created_at timestamptz DEFAULT now());
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects TO anon, authenticated;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql AS
  $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`;

/** De migraties weigeren te draaien als er geen enkel AFC-lid is. */
const TEST_MEMBER = `
INSERT INTO auth.users (id, email, email_confirmed_at)
  VALUES ('11111111-1111-4111-8111-111111111111', 'test@afcgent.be', now());
INSERT INTO auth.identities (user_id, provider, identity_data)
  VALUES ('11111111-1111-4111-8111-111111111111', 'azure', '{}');
`;

const db = new PGlite();

async function run(label, sql) {
  try {
    await db.exec(sql);
  } catch (error) {
    console.error(`✗ ${label}: ${error.message}`);
    process.exit(1);
  }
}

async function inventory() {
  const { rows } = await db.query(read('schema-inventory.sql').trim().replace(/;$/, ''));
  return rows[0].inventaris;
}

/** Toont elk verschil en geeft terug of beide gelijk zijn. */
function compare(title, expected, expectedName, actual, actualName) {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
  const differences = names.filter((name) => expected[name] !== actual[name]);
  if (differences.length === 0) {
    console.log(`✓ ${title}: ${names.length} onderdelen gelijk`);
    return true;
  }
  console.log(`✗ ${title}: ${differences.length} verschillen`);
  for (const name of differences) {
    console.log(`\n  ${name}`);
    console.log(`    ${expectedName}: ${expected[name] ?? '(ontbreekt)'}`);
    console.log(`    ${actualName}: ${actual[name] ?? '(ontbreekt)'}`);
  }
  console.log('');
  return false;
}

/** Maakt Supabase zelf aan als "automatic RLS" aanstaat; hoort niet bij ons schema. */
const PLATFORM_PARTS = ['functie rls_auto_enable()', 'uitvoerrecht rls_auto_enable()'];

/** Leest de JSON-cel zelf, of de CSV-export van Supabase met die ene cel. */
function readLive(path) {
  let text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!text.startsWith('{') && !text.startsWith('[')) {
    text = text.slice(text.indexOf('\n') + 1).trim().replace(/^"|"$/g, '').replace(/""/g, '"');
  }
  let data = JSON.parse(text);
  if (Array.isArray(data)) data = data[0];
  if (data.inventaris) data = data.inventaris;
  if (typeof data === 'string') data = JSON.parse(data);
  for (const name of PLATFORM_PARTS) delete data[name];
  return data;
}

await run('Supabase-basis', SUPABASE_BASE);
await run('schema-post-v2.sql', read('schema-post-v2.sql'));
const schema = await inventory();
console.log('✓ schema-post-v2.sql bouwt een lege database op');

const { rows: problems } = await db.query(read('security-check.sql').trim().replace(/;$/, ''));
let ok = problems.length === 0;
if (ok) console.log('✓ security-check.sql meldt geen problemen');
for (const { probleem, waar } of problems) console.log(`✗ security-check: ${probleem} (${waar})`);

await run('testlid', TEST_MEMBER);
const migrations = readdirSync(DATABASE_DIR)
  .filter((file) => /^schema-migration-to-v\d+.*\.sql$/.test(file))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
for (const file of migrations) await run(file, read(file));
ok =
  compare(
    `Schema tegenover ${migrations.length} migraties`,
    schema,
    'schema-post-v2.sql',
    await inventory(),
    'na migraties    ',
  ) && ok;

const livePath = process.argv[2];
if (livePath) {
  ok =
    compare('Schema tegenover de echte database', schema, 'schema-post-v2.sql', readLive(livePath), 'echte database  ') &&
    ok;
}

process.exit(ok ? 0 : 1);

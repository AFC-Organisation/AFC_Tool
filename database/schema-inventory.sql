-- AFC Tool — inventaris van de databasestructuur. Leest alleen, wijzigt niets,
-- en bevat geen gegevens van deelnemers of leden.
--
-- Zo vergelijk je de echte database met schema-post-v2.sql:
--   1. Draai dit in de Supabase SQL editor. Het resultaat is één cel met JSON.
--   2. Bewaar die cel (of de CSV-export) als bestand, bv. live.json.
--   3. In frontend/:  npm run db:check -- pad/naar/live.json

WITH tabellen AS (
  SELECT c.oid, c.relname, c.relkind, c.relrowsecurity, c.reloptions, n.nspname,
         n.nspname || '.' || c.relname AS naam
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'private') AND c.relkind IN ('r', 'p', 'v', 'm')
    -- Back-up van de v2-migratie: hoort niet bij het schema.
    AND c.relname <> '_afc_migration_backup'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
),
functies AS (
  SELECT p.*, p.oid::regprocedure::text AS naam
  FROM pg_proc p
  WHERE p.pronamespace::regnamespace::text IN ('public', 'private') AND p.prokind = 'f'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
),
onderdelen (naam, definitie) AS (
  SELECT 'enum ' || t.typname, string_agg(e.enumlabel, ', ' ORDER BY e.enumlabel)
  FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
  WHERE t.typnamespace = 'public'::regnamespace
  GROUP BY t.typname

  UNION ALL
  SELECT CASE WHEN relkind IN ('v', 'm') THEN 'view ' ELSE 'tabel ' END || naam,
         CASE WHEN relkind IN ('v', 'm') THEN coalesce(reloptions::text, '') || pg_get_viewdef(oid)
              WHEN relrowsecurity THEN 'RLS aan' ELSE 'RLS uit' END
  FROM tabellen

  UNION ALL
  SELECT 'kolom ' || t.naam || '.' || a.attname,
         format_type(a.atttypid, a.atttypmod)
           || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END
           || coalesce(' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid), '')
  FROM tabellen t
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE t.relkind IN ('r', 'p')

  -- Zonder de naam: die verschilt soms, de betekenis niet.
  UNION ALL
  SELECT 'constraint ' || t.naam || ' ' || pg_get_constraintdef(c.oid), 'aanwezig'
  FROM tabellen t JOIN pg_constraint c ON c.conrelid = t.oid
  WHERE c.contype IN ('c', 'f')

  UNION ALL
  SELECT 'index ' || regexp_replace(pg_get_indexdef(i.indexrelid), 'INDEX \S+ ON', 'INDEX ON'),
         'aanwezig'
  FROM tabellen t JOIN pg_index i ON i.indrelid = t.oid

  UNION ALL
  SELECT 'trigger ' || t.naam || ' ' || g.tgname, pg_get_triggerdef(g.oid)
  FROM tabellen t JOIN pg_trigger g ON g.tgrelid = t.oid
  WHERE NOT g.tgisinternal

  UNION ALL
  SELECT 'policy ' || p.schemaname || '.' || p.tablename || ' "' || p.policyname || '"',
         concat_ws(' | ', p.permissive, p.cmd, p.roles::text,
                   'USING ' || p.qual, 'CHECK ' || p.with_check)
  FROM pg_policies p
  WHERE (p.schemaname = 'public' AND p.tablename <> '_afc_migration_backup')
     OR (p.schemaname = 'storage' AND p.tablename = 'objects')

  UNION ALL
  SELECT 'functie ' || f.naam,
         concat_ws(' | ', pg_get_function_result(f.oid), f.provolatile,
                   CASE WHEN f.prosecdef THEN 'SECURITY DEFINER' END, f.proconfig::text,
                   'code ' || md5(regexp_replace(f.prosrc, '\s+', ' ', 'g')))
  FROM functies f

  UNION ALL
  SELECT 'uitvoerrecht ' || f.naam,
         coalesce((SELECT string_agg(r, ', ' ORDER BY r) FROM unnest(ARRAY['anon', 'authenticated']) r
                   WHERE has_function_privilege(r, f.oid, 'EXECUTE')), 'niemand')
  FROM functies f

  UNION ALL
  SELECT 'tabelrecht ' || r || ' ' || t.naam,
         coalesce((SELECT string_agg(p, ', ' ORDER BY p)
                   FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE',
                                     'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
                   WHERE has_table_privilege(r, t.oid, p)), 'geen')
  FROM tabellen t CROSS JOIN unnest(ARRAY['anon', 'authenticated']) r

  UNION ALL
  SELECT 'kolomrecht anon ' || t.naam, string_agg(a.attname, ', ' ORDER BY a.attname)
  FROM tabellen t
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE has_column_privilege('anon', t.oid, a.attnum, 'SELECT')
  GROUP BY t.naam

  UNION ALL
  SELECT 'bucket ' || b.id,
         concat_ws(' | ', CASE WHEN b.public THEN 'publiek' ELSE 'privé' END,
                   b.file_size_limit::text, b.allowed_mime_types::text)
  FROM storage.buckets b
)
SELECT jsonb_object_agg(naam, definitie) AS inventaris FROM onderdelen;

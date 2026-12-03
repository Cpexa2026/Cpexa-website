const assert = require('assert')
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const db = 'cpexa_restore_demo'
const dumpPath = path.join('/tmp', 'cpexa-restore-demo.sql')
const root = __dirname

function psql(database, args, input) {
  return execFileSync('sudo', ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', database, ...args], {
    input,
    encoding: 'utf8'
  })
}

function sql(database, statement) {
  return psql(database, ['-c', statement])
}

function file(database, filePath) {
  return psql(database, ['-f', filePath])
}

sql('postgres', `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()`)
sql('postgres', `drop database if exists ${db}`)
sql('postgres', `create database ${db}`)
sql(db, `
  create extension if not exists pgcrypto;
  do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
  create schema if not exists storage;
  create table if not exists storage.buckets (
    id text primary key,
    name text,
    public boolean
  );
`)
for (const name of ['staff.sql', 'marketing-pages.sql', 'member-scope.sql']) {
  file(db, path.join(root, 'supabase', name))
}
sql(db, `
  insert into public.staff_workspace (kind, id, title, body, status)
  values ('page', 'restore-check', 'Restore check', 'Sample row for the restore demonstration.', 'draft');
  insert into public.page_views (path, day, views)
  values ('/restore-check', '2026-12-03', 1);
`)
const dump = execFileSync('sudo', [
  '-u', 'postgres', 'pg_dump', '--data-only', '--column-inserts', '--no-owner',
  '-d', db,
  '-t', 'public.staff_workspace',
  '-t', 'public.marketing_pages',
  '-t', 'public.member_preferences',
  '-t', 'public.member_threads',
  '-t', 'public.member_archives',
  '-t', 'public.page_views'
], { encoding: 'utf8' })
assert.equal(dump.includes('@'), false)
fs.writeFileSync(dumpPath, dump)

sql('postgres', `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()`)
sql('postgres', `drop database if exists ${db}`)
sql('postgres', `create database ${db}`)
sql(db, `
  create extension if not exists pgcrypto;
  create schema if not exists storage;
  create table if not exists storage.buckets (
    id text primary key,
    name text,
    public boolean
  );
`)
for (const name of ['staff.sql', 'marketing-pages.sql', 'member-scope.sql']) {
  file(db, path.join(root, 'supabase', name))
}
file(db, dumpPath)

const title = sql(db, `select title from public.staff_workspace where kind = 'page' and id = 'restore-check'`).trim()
const views = sql(db, `select views from public.page_views where path = '/restore-check'`).trim()
const bucket = sql(db, `select id from storage.buckets where id = 'site-media'`).trim()
assert.match(title, /Restore check/)
assert.match(views, /\b1\b/)
assert.match(bucket, /site-media/)
fs.unlinkSync(dumpPath)
sql('postgres', `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()`)
sql('postgres', `drop database if exists ${db}`)
console.log('backup restore demonstration passed')

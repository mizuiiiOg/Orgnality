-- Run this in Supabase → SQL Editor. Safe to run even though the table already exists.

alter table public.bots add column if not exists voice_sample_path text;
alter table public.bots drop column if exists fish_key;
alter table public.bots drop column if exists fish_voice_id;

-- First, in the Supabase dashboard: Storage → New bucket → name it exactly "voice-samples" → Public: OFF → Create.
-- Then run this in SQL Editor.

create policy "Users can upload their own voice samples"
on storage.objects for insert
with check (bucket_id = 'voice-samples' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can view their own voice samples"
on storage.objects for select
using (bucket_id = 'voice-samples' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can update their own voice samples"
on storage.objects for update
using (bucket_id = 'voice-samples' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can delete their own voice samples"
on storage.objects for delete
using (bucket_id = 'voice-samples' and (storage.foldername(name))[1] = auth.uid()::text);

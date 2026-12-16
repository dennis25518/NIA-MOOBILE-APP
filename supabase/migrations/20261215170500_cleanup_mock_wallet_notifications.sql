DELETE FROM public.notifications
WHERE id IN (
  '39622ae2-7d11-4ec6-b6c9-24555bab3176'::uuid,
  'ad1185ff-cf71-4248-b5bc-ae8638fe017e'::uuid
)
  AND recipient_id = '19c6f715-9348-40e5-91f5-74ebaea172fc'
  AND type = 'wallet';

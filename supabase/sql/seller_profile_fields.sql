-- ============================================================================
-- NIA Social Commerce Marketplace - Seller Profile Bio & Category Fields
-- ============================================================================
-- Paste into Supabase Dashboard -> SQL Editor to enable saving and displaying
-- seller Category and Bio on Edit Profile, My Profile, and Public Profiles.
-- ============================================================================

ALTER TABLE public.sellers
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT;

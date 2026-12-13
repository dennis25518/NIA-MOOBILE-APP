-- ============================================================================
-- NIA Social Commerce Marketplace - Story Overlays (Draggable Text & Stickers)
-- ============================================================================
-- Run in Supabase Dashboard -> SQL Editor to persist positioned & styled story
-- text captions and animated motion stickers for all viewers.
-- ============================================================================

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS overlays JSONB NOT NULL DEFAULT '[]'::jsonb;

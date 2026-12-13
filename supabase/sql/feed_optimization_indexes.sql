-- ============================================================================
-- NIA Social Commerce Marketplace - Feed Optimization Indexes
-- ============================================================================
-- Paste these into your Supabase Dashboard -> SQL Editor to enable lightning-fast
-- cursor pagination and eliminate full-table scans.
-- ============================================================================

-- 1. Primary composite index for the main feed (status + created_at)
-- Speeds up: SELECT * FROM listings WHERE status = 'active' ORDER BY created_at DESC
CREATE INDEX IF NOT EXISTS idx_listings_feed_cursor 
ON public.listings (status, created_at DESC);

-- 2. Category discovery index
-- Speeds up: SELECT * FROM listings WHERE category = 'Phones' AND status = 'active' ORDER BY created_at DESC
CREATE INDEX IF NOT EXISTS idx_listings_category_feed 
ON public.listings (category, status, created_at DESC);

-- 3. Seller profile inventory index
-- Speeds up: SELECT * FROM listings WHERE seller_id = '...' ORDER BY created_at DESC
CREATE INDEX IF NOT EXISTS idx_listings_seller_inventory 
ON public.listings (seller_id, created_at DESC);

-- 4. Boosted listings priority index
-- Speeds up: SELECT * FROM listings WHERE is_boosted = true AND boost_expires_at > NOW()
CREATE INDEX IF NOT EXISTS idx_listings_active_boosts 
ON public.listings (is_boosted, boost_expires_at) 
WHERE is_boosted = true;

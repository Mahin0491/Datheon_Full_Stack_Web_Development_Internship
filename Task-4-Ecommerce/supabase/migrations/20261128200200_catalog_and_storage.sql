-- ============================================================================
-- AromaByte Migration 002: Categories, Products (BDT/Poisha), Images & Storage
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  legacy_api_slug text UNIQUE,
  description text NOT NULL DEFAULT '',
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_categories_name_not_blank CHECK (char_length(trim(name)) >= 2)
);

CREATE INDEX IF NOT EXISTS idx_categories_active_order
  ON public.categories (is_active, display_order, name);

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_fakestore_id integer UNIQUE CHECK (legacy_fakestore_id IS NULL OR legacy_fakestore_id > 0),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  sku text NOT NULL UNIQUE CHECK (char_length(trim(sku)) >= 3),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 220),
  description text NOT NULL DEFAULT '',
  currency char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  price_poisha integer NOT NULL CHECK (price_poisha >= 0),
  compare_at_price_poisha integer CHECK (
    compare_at_price_poisha IS NULL OR compare_at_price_poisha >= price_poisha
  ),
  stock_qty integer NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  low_stock_threshold integer NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  rating_rate numeric(2,1) NOT NULL DEFAULT 0.0 CHECK (rating_rate >= 0 AND rating_rate <= 5),
  rating_count integer NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  is_demo boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category_active
  ON public.products (category_id, is_active);

CREATE INDEX IF NOT EXISTS idx_products_active_price
  ON public.products (is_active, price_poisha);

CREATE INDEX IF NOT EXISTS idx_products_stock
  ON public.products (stock_qty)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_products_search
  ON public.products
  USING GIN (
    to_tsvector(
      'english',
      coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(sku, '')
    )
  );

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_url text NOT NULL CHECK (image_url ~ '^https?://' OR image_url ~ '^\./assets/'),
  storage_path text,
  alt_text text NOT NULL DEFAULT '',
  is_primary boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_product_images_order UNIQUE (product_id, display_order)
);

CREATE INDEX IF NOT EXISTS idx_product_images_product
  ON public.product_images (product_id, display_order);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_images_primary
  ON public.product_images (product_id)
  WHERE is_primary = true;

DROP TRIGGER IF EXISTS trg_product_images_updated_at ON public.product_images;
CREATE TRIGGER trg_product_images_updated_at
  BEFORE UPDATE ON public.product_images
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Supabase Storage Bucket for Admin Product Images (5 MB max, JPEG/PNG/WebP only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

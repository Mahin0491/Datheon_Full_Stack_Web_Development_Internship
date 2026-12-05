-- ============================================================================
-- AromaByte Seed 001: Initial Categories & 20 Clearly Marked Demo Products
-- Canonical catalog pricing stored in BDT integer poisha (base_price_poisha),
-- accompanied by realistic shipping weights and package classifications for
-- domestic Bangladesh delivery and international air shipping calculations.
-- NOTE: Demo prices are illustrative only and must not be treated as live
--       merchant pricing.
-- ============================================================================

-- 1. Seed Approved Categories
INSERT INTO public.categories (id, name, slug, legacy_api_slug, description, display_order, is_active)
VALUES
  (
    '00000000-0000-4000-8000-000000000001',
    'Electronics',
    'electronics',
    'electronics',
    'Storage drives, displays, and everyday computing accessories.',
    1,
    true
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    'Jewelry',
    'jewelry',
    'jewelery',
    'Gold-plated, sterling, and handcrafted ornamental accessories.',
    2,
    true
  ),
  (
    '00000000-0000-4000-8000-000000000003',
    'Men''s Clothing',
    'mens-clothing',
    'men''s clothing',
    'Everyday menswear, outerwear, and utility carry.',
    3,
    true
  ),
  (
    '00000000-0000-4000-8000-000000000004',
    'Women''s Clothing',
    'womens-clothing',
    'women''s clothing',
    'Outerwear, casual tops, and seasonal womenswear staples.',
    4,
    true
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  legacy_api_slug = EXCLUDED.legacy_api_slug,
  description = EXCLUDED.description,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active;

-- 2. Seed 20 Demo Products (BDT base_price_poisha + weights/oversized flags)
INSERT INTO public.products (
  id,
  legacy_fakestore_id,
  category_id,
  sku,
  slug,
  title,
  description,
  base_currency,
  base_price_poisha,
  weight_grams,
  is_oversized,
  shipping_class,
  stock_qty,
  low_stock_threshold,
  rating_rate,
  rating_count,
  is_demo,
  is_active
)
VALUES
  (
    '00000000-0000-4000-8000-000000000101', 1,
    '00000000-0000-4000-8000-000000000003',
    'AB-DEMO-MC-001', 'fjallraven-foldsack-no-1-backpack',
    '[Demo] Fjallraven Foldsack No. 1 Laptop Backpack',
    'Demo catalog item. Everyday commuter pack with padded 15-inch laptop sleeve.',
    'BDT', 485000, 650, false, 'standard', 18, 5, 3.9, 120, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000102', 2,
    '00000000-0000-4000-8000-000000000003',
    'AB-DEMO-MC-002', 'mens-casual-premium-slim-fit-tshirt',
    '[Demo] Mens Casual Premium Slim Fit T-Shirt',
    'Demo catalog item. Breathable raglan Henley tee with contrast three-button placket.',
    'BDT', 115000, 260, false, 'standard', 35, 5, 4.1, 259, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000103', 3,
    '00000000-0000-4000-8000-000000000003',
    'AB-DEMO-MC-003', 'mens-cotton-jacket',
    '[Demo] Mens Cotton Utility Jacket',
    'Demo catalog item. Mid-weight brushed cotton outerwear suitable for cool evenings.',
    'BDT', 345000, 820, false, 'standard', 22, 5, 4.7, 500, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000104', 4,
    '00000000-0000-4000-8000-000000000003',
    'AB-DEMO-MC-004', 'mens-casual-slim-fit-pullover',
    '[Demo] Mens Casual Slim Fit Long Sleeve',
    'Demo catalog item. Soft-knit everyday long-sleeve shirt.',
    'BDT', 129000, 320, false, 'standard', 28, 5, 2.1, 430, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000105', 5,
    '00000000-0000-4000-8000-000000000002',
    'AB-DEMO-JW-005', 'naga-gold-silver-dragon-bracelet',
    '[Demo] Naga Gold & Silver Dragon Chain Bracelet',
    'Demo catalog item. Sculpted dual-tone station bracelet.',
    'BDT', 1250000, 180, false, 'fragile', 8, 3, 4.6, 400, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000106', 6,
    '00000000-0000-4000-8000-000000000002',
    'AB-DEMO-JW-006', 'solid-gold-petite-micropave-band',
    '[Demo] Solid Gold Petite Micropave Band',
    'Demo catalog item. Fine pavé-accented band crafted for subtle daily wear.',
    'BDT', 890000, 120, false, 'fragile', 10, 3, 3.9, 70, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000107', 7,
    '00000000-0000-4000-8000-000000000002',
    'AB-DEMO-JW-007', 'white-gold-plated-princess-ring',
    '[Demo] White Gold Plated Princess Cut Ring',
    'Demo catalog item. Classic solitaire-style plated dress ring.',
    'BDT', 149000, 110, false, 'fragile', 25, 5, 3.0, 400, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000108', 8,
    '00000000-0000-4000-8000-000000000002',
    'AB-DEMO-JW-008', 'rose-gold-plated-double-studs',
    '[Demo] Rose Gold Plated Stainless Double Studs',
    'Demo catalog item. Lightweight polished 316L stainless steel ear studs.',
    'BDT', 95000, 100, false, 'fragile', 30, 5, 1.9, 100, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000109', 9,
    '00000000-0000-4000-8000-000000000001',
    'AB-DEMO-EL-009', 'wd-2tb-elements-portable-hdd',
    '[Demo] WD 2TB Elements Portable External Hard Drive',
    'Demo catalog item. USB 3.0 high-capacity portable storage drive.',
    'BDT', 785000, 320, false, 'fragile', 15, 5, 3.3, 203, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000110', 10,
    '00000000-0000-4000-8000-000000000001',
    'AB-DEMO-EL-010', 'sandisk-ssd-plus-1tb-internal',
    '[Demo] SanDisk SSD PLUS 1TB Internal SATA SSD',
    'Demo catalog item. SATA III 2.5-inch solid-state drive upgrade.',
    'BDT', 895000, 180, false, 'fragile', 14, 5, 2.9, 470, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000111', 11,
    '00000000-0000-4000-8000-000000000001',
    'AB-DEMO-EL-011', 'silicon-power-256gb-3d-nand-ssd',
    '[Demo] Silicon Power 256GB 3D NAND Internal SSD',
    'Demo catalog item. SLC cache performance boost 2.5-inch SATA III SSD.',
    'BDT', 315000, 160, false, 'fragile', 20, 5, 4.8, 319, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000112', 12,
    '00000000-0000-4000-8000-000000000001',
    'AB-DEMO-EL-012', 'wd-4tb-gaming-portable-drive',
    '[Demo] WD 4TB Portable Gaming External Drive',
    'Demo catalog item. Compact 4TB USB 3.0 drive for consoles and backups.',
    'BDT', 1320000, 380, false, 'fragile', 12, 4, 4.8, 400, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000113', 13,
    '00000000-0000-4000-8000-000000000001',
    'AB-DEMO-EL-013', 'acer-sb220q-21-5-ips-monitor',
    '[Demo] Acer SB220Q 21.5-Inch Full HD IPS Display',
    'Demo catalog item. Ultra-thin 1080p IPS monitor with slim zero-frame bezel.',
    'BDT', 1650000, 3800, true, 'oversized', 9, 3, 2.9, 250, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000114', 14,
    '00000000-0000-4000-8000-000000000001',
    'AB-DEMO-EL-014', 'samsung-49-curved-gaming-monitor',
    '[Demo] Samsung 49-Inch QLED Curved Ultrawide Monitor',
    'Demo catalog item. Dual-QHD 144Hz super ultrawide workstation and gaming display.',
    'BDT', 9850000, 12500, true, 'oversized', 4, 2, 2.2, 140, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000115', 15,
    '00000000-0000-4000-8000-000000000004',
    'AB-DEMO-WC-015', 'biylaclesen-womens-3in1-winter-coat',
    '[Demo] BIYLACLESEN Women 3-in-1 Detachable Coat',
    'Demo catalog item. Weather-resistant shell with removable fleece inner jacket.',
    'BDT', 395000, 1100, false, 'heavy', 16, 5, 2.6, 235, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000116', 16,
    '00000000-0000-4000-8000-000000000004',
    'AB-DEMO-WC-016', 'lock-and-love-womens-faux-moto-jacket',
    '[Demo] Lock and Love Women Hooded Faux Leather Jacket',
    'Demo catalog item. Faux leather moto silhouette with detachable knit hood.',
    'BDT', 265000, 880, false, 'standard', 20, 5, 2.9, 340, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000117', 17,
    '00000000-0000-4000-8000-000000000004',
    'AB-DEMO-WC-017', 'rain-jacket-women-windbreaker',
    '[Demo] Women Striped Lined Windbreaker Raincoat',
    'Demo catalog item. Lightweight hooded rain shell for monsoon commutes.',
    'BDT', 289000, 460, false, 'standard', 24, 5, 3.8, 679, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000118', 18,
    '00000000-0000-4000-8000-000000000004',
    'AB-DEMO-WC-018', 'mbj-womens-boat-neck-short-sleeve',
    '[Demo] MBJ Women Short Sleeve Boat Neck Top',
    'Demo catalog item. Soft stretch rayon-spandex everyday top.',
    'BDT', 89000, 220, false, 'standard', 40, 5, 4.7, 130, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000119', 19,
    '00000000-0000-4000-8000-000000000004',
    'AB-DEMO-WC-019', 'opna-womens-moisture-wicking-tee',
    '[Demo] Opna Women Moisture-Wicking Active Tee',
    'Demo catalog item. Breathable athletic crewneck t-shirt.',
    'BDT', 79000, 200, false, 'standard', 42, 5, 4.5, 146, true, true
  ),
  (
    '00000000-0000-4000-8000-000000000120', 20,
    '00000000-0000-4000-8000-000000000004',
    'AB-DEMO-WC-020', 'danvouy-womens-casual-cotton-tshirt',
    '[Demo] DANVOUY Women Casual Cotton T-Shirt',
    'Demo catalog item. Relaxed cotton blend everyday casual tee.',
    'BDT', 95000, 240, false, 'standard', 36, 5, 3.6, 145, true, true
  )
ON CONFLICT (slug) DO UPDATE SET
  legacy_fakestore_id = EXCLUDED.legacy_fakestore_id,
  category_id = EXCLUDED.category_id,
  sku = EXCLUDED.sku,
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  base_currency = EXCLUDED.base_currency,
  base_price_poisha = EXCLUDED.base_price_poisha,
  weight_grams = EXCLUDED.weight_grams,
  is_oversized = EXCLUDED.is_oversized,
  shipping_class = EXCLUDED.shipping_class,
  stock_qty = EXCLUDED.stock_qty,
  is_demo = EXCLUDED.is_demo,
  is_active = EXCLUDED.is_active;

-- 3. Seed Primary Product Images
INSERT INTO public.product_images (product_id, image_url, alt_text, is_primary, display_order)
VALUES
  ('00000000-0000-4000-8000-000000000101', 'https://fakestoreapi.com/img/81fPKd-2AYL._AC_SL1500_t.png', '[Demo] Fjallraven Foldsack No. 1 Laptop Backpack', true, 0),
  ('00000000-0000-4000-8000-000000000102', 'https://fakestoreapi.com/img/71-3HjGNDUL._AC_SY879._SX._UX._SY._UY_t.png', '[Demo] Mens Casual Premium Slim Fit T-Shirt', true, 0),
  ('00000000-0000-4000-8000-000000000103', 'https://fakestoreapi.com/img/71li-ujtlUL._AC_UX679_t.png', '[Demo] Mens Cotton Utility Jacket', true, 0),
  ('00000000-0000-4000-8000-000000000104', 'https://fakestoreapi.com/img/71YXzeOuslL._AC_UY879_t.png', '[Demo] Mens Casual Slim Fit Long Sleeve', true, 0),
  ('00000000-0000-4000-8000-000000000105', 'https://fakestoreapi.com/img/71pWzhdJNwL._AC_UL640_QL65_ML3_t.png', '[Demo] Naga Gold & Silver Dragon Chain Bracelet', true, 0),
  ('00000000-0000-4000-8000-000000000106', 'https://fakestoreapi.com/img/61sbMiUnoGL._AC_UL640_QL65_ML3_t.png', '[Demo] Solid Gold Petite Micropave Band', true, 0),
  ('00000000-0000-4000-8000-000000000107', 'https://fakestoreapi.com/img/71YAIFU48IL._AC_UL640_QL65_ML3_t.png', '[Demo] White Gold Plated Princess Cut Ring', true, 0),
  ('00000000-0000-4000-8000-000000000108', 'https://fakestoreapi.com/img/51UDEzMJVpL._AC_UL640_QL65_ML3_t.png', '[Demo] Rose Gold Plated Stainless Double Studs', true, 0),
  ('00000000-0000-4000-8000-000000000109', 'https://fakestoreapi.com/img/61IBBVJvSDL._AC_SY879_t.png', '[Demo] WD 2TB Elements Portable External Hard Drive', true, 0),
  ('00000000-0000-4000-8000-000000000110', 'https://fakestoreapi.com/img/61U7T1koQqL._AC_SX679_t.png', '[Demo] SanDisk SSD PLUS 1TB Internal SATA SSD', true, 0),
  ('00000000-0000-4000-8000-000000000111', 'https://fakestoreapi.com/img/71kWymZ+c+L._AC_SX679_t.png', '[Demo] Silicon Power 256GB 3D NAND Internal SSD', true, 0),
  ('00000000-0000-4000-8000-000000000112', 'https://fakestoreapi.com/img/61mtL65D4cL._AC_SX679_t.png', '[Demo] WD 4TB Portable Gaming External Drive', true, 0),
  ('00000000-0000-4000-8000-000000000113', 'https://fakestoreapi.com/img/81QpkIctqPL._AC_SX679_t.png', '[Demo] Acer SB220Q 21.5-Inch Full HD IPS Display', true, 0),
  ('00000000-0000-4000-8000-000000000114', 'https://fakestoreapi.com/img/81Zt42ioCgL._AC_SX679_t.png', '[Demo] Samsung 49-Inch QLED Curved Ultrawide Monitor', true, 0),
  ('00000000-0000-4000-8000-000000000115', 'https://fakestoreapi.com/img/51Y5NI-I5jL._AC_UX679_t.png', '[Demo] BIYLACLESEN Women 3-in-1 Detachable Coat', true, 0),
  ('00000000-0000-4000-8000-000000000116', 'https://fakestoreapi.com/img/81XH0e8fefL._AC_UY879_t.png', '[Demo] Lock and Love Women Hooded Faux Leather Jacket', true, 0),
  ('00000000-0000-4000-8000-000000000117', 'https://fakestoreapi.com/img/71HblAHs5xL._AC_UY879_-2t.png', '[Demo] Women Striped Lined Windbreaker Raincoat', true, 0),
  ('00000000-0000-4000-8000-000000000118', 'https://fakestoreapi.com/img/71z3kpMAYsL._AC_UY879_t.png', '[Demo] MBJ Women Short Sleeve Boat Neck Top', true, 0),
  ('00000000-0000-4000-8000-000000000119', 'https://fakestoreapi.com/img/51eg55uWmdL._AC_UX679_t.png', '[Demo] Opna Women Moisture-Wicking Active Tee', true, 0),
  ('00000000-0000-4000-8000-000000000120', 'https://fakestoreapi.com/img/61pHAEJ4NML._AC_UX679_t.png', '[Demo] DANVOUY Women Casual Cotton T-Shirt', true, 0)
ON CONFLICT (product_id, display_order) DO UPDATE SET
  image_url = EXCLUDED.image_url,
  alt_text = EXCLUDED.alt_text,
  is_primary = EXCLUDED.is_primary;

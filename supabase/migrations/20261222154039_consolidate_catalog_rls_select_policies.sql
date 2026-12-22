-- Consolidate owner and published-catalog SELECT access into one policy
-- per table. Preserve public visibility and tenant ownership while avoiding
-- repeated permissive SELECT policy evaluation for authenticated users.

-- CATEGORIES
DROP POLICY IF EXISTS owner_manage_categories ON public.categories;
DROP POLICY IF EXISTS public_read_categories_published ON public.categories;
CREATE POLICY catalog_read_categories ON public.categories
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = store_id
    OR (
      is_active = true
      AND store_id IN (
        SELECT p.id FROM public.profiles p
        WHERE p.slug IS NOT NULL AND p.slug <> ''
      )
    )
  );
CREATE POLICY owner_insert_categories ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_update_categories ON public.categories
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = store_id)
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_delete_categories ON public.categories
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = store_id);

-- COUPONS
DROP POLICY IF EXISTS owner_manage_coupons ON public.coupons;
DROP POLICY IF EXISTS public_read_active_coupons ON public.coupons;
CREATE POLICY catalog_read_coupons ON public.coupons
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = store_id
    OR (
      is_active = true
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = coupons.store_id AND p.slug IS NOT NULL
      )
    )
  );
CREATE POLICY owner_insert_coupons ON public.coupons
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_update_coupons ON public.coupons
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = store_id)
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_delete_coupons ON public.coupons
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = store_id);

-- PRODUCTS
DROP POLICY IF EXISTS owner_manage_products ON public.products;
DROP POLICY IF EXISTS public_read_products_published ON public.products;
CREATE POLICY catalog_read_products ON public.products
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = store_id
    OR (
      is_available = true
      AND store_id IN (
        SELECT p.id FROM public.profiles p
        WHERE p.slug IS NOT NULL AND p.slug <> ''
      )
    )
  );
CREATE POLICY owner_insert_products ON public.products
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_update_products ON public.products
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = store_id)
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_delete_products ON public.products
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = store_id);

-- PRODUCT OPTIONS
DROP POLICY IF EXISTS "Owner manage product options" ON public.product_options;
DROP POLICY IF EXISTS public_read_product_options_published ON public.product_options;
CREATE POLICY catalog_read_product_options ON public.product_options
  FOR SELECT TO public
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND (
          p.store_id = (SELECT auth.uid())
          OR p.store_id IN (
            SELECT profile.id FROM public.profiles profile
            WHERE profile.slug IS NOT NULL AND profile.slug <> ''
          )
        )
    )
  );
CREATE POLICY owner_insert_product_options ON public.product_options
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  );
CREATE POLICY owner_update_product_options ON public.product_options
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  );
CREATE POLICY owner_delete_product_options ON public.product_options
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  );

-- PRODUCT SKUS
DROP POLICY IF EXISTS owner_manage_product_skus ON public.product_skus;
DROP POLICY IF EXISTS public_read_product_skus_published ON public.product_skus;
CREATE POLICY catalog_read_product_skus ON public.product_skus
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
    OR (
      active = true
      AND product_id IN (
        SELECT p.id FROM public.products p
        WHERE p.store_id IN (
          SELECT profile.id FROM public.profiles profile
          WHERE profile.slug IS NOT NULL AND profile.slug <> ''
        )
      )
    )
  );
CREATE POLICY owner_insert_product_skus ON public.product_skus
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  );
CREATE POLICY owner_update_product_skus ON public.product_skus
  FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  )
  WITH CHECK (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  );
CREATE POLICY owner_delete_product_skus ON public.product_skus
  FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  );

-- PROFILES
DROP POLICY IF EXISTS "Owner manage profiles" ON public.profiles;
DROP POLICY IF EXISTS public_read_published_stores ON public.profiles;
CREATE POLICY owner_or_public_read_profiles ON public.profiles
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = id
    OR (slug IS NOT NULL AND slug <> '')
  );
CREATE POLICY owner_insert_profiles ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);
CREATE POLICY owner_update_profiles ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);
CREATE POLICY owner_delete_profiles ON public.profiles
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = id);

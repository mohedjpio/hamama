-- The public directory: what a restaurant cooks and where it is, plus the
-- Arabic-insensitive search that sits behind the directory page.

ALTER TABLE "Restaurant" ADD COLUMN "cuisine" text;
ALTER TABLE "Restaurant" ADD COLUMN "area" text;

-- Trigram indexes are what make "LIKE '%word%'" over every dish name cheap.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- One normalization for both sides of a search, so the spelling a guest types
-- and the spelling an owner typed meet on the same key: alef in all its forms
-- to bare alef, ى to ي, ة to ه, ؤ/ئ to و/ي, tashkeel and tatweel dropped, a
-- leading ال dropped from every word, whitespace collapsed. Whole-character
-- replace() rather than translate(), so it behaves the same whatever the
-- database encoding is. IMMUTABLE so it can be indexed; the same function runs
-- on the query at search time.
CREATE OR REPLACE FUNCTION hamama_norm(input text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT trim(regexp_replace(
           regexp_replace(
             replace(replace(replace(replace(replace(replace(replace(replace(
               regexp_replace(lower(input), 'ً|ٌ|ٍ|َ|ُ|ِ|ّ|ْ|ٰ|ـ', '', 'g'),
               'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ٱ', 'ا'),
               'ى', 'ي'), 'ة', 'ه'), 'ؤ', 'و'), 'ئ', 'ي'),
             '(^|\s)ال', '\1', 'g'),
           '\s+', ' ', 'g'))
$$;

CREATE INDEX "Restaurant_name_norm_trgm" ON "Restaurant" USING gin (hamama_norm(name) gin_trgm_ops);
CREATE INDEX "Restaurant_nameEn_norm_trgm" ON "Restaurant" USING gin (hamama_norm(coalesce("nameEn", '')) gin_trgm_ops);
CREATE INDEX "Product_name_norm_trgm" ON "Product" USING gin (hamama_norm(name) gin_trgm_ops);
CREATE INDEX "Category_name_norm_trgm" ON "Category" USING gin (hamama_norm(name) gin_trgm_ops);

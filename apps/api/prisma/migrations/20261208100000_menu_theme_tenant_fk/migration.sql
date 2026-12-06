-- A menu may only point at a theme of its own restaurant.
--
-- The link was a single-column FK (themeId -> MenuTheme.id), so the tenant match
-- was a rule the services had to remember. It is now composite:
-- (themeId, restaurantId) -> (id, restaurantId).
--
-- MATCH SIMPLE (the PostgreSQL default) skips the check whenever a referencing
-- column is NULL, so a menu with no theme keeps writing exactly as before. A
-- MATCH FULL declaration would break every theme-less menu, which is why it is
-- not used.
--
-- ON DELETE NO ACTION replaces ON DELETE SET NULL: SET NULL would try to null
-- both columns and fail on the NOT NULL restaurantId, and a theme delete is
-- refused while a menu still references it (ThemesService.remove clears those
-- links first). NO ACTION rather than RESTRICT so deleting a restaurant, which
-- cascades to both "Menu" and "MenuTheme", still succeeds inside one statement.

CREATE UNIQUE INDEX "MenuTheme_id_restaurantId_key" ON "MenuTheme"("id", "restaurantId");

ALTER TABLE "Menu" DROP CONSTRAINT "Menu_themeId_fkey";

ALTER TABLE "Menu" ADD CONSTRAINT "Menu_themeId_restaurantId_fkey"
  FOREIGN KEY ("themeId", "restaurantId") REFERENCES "MenuTheme"("id", "restaurantId")
  ON DELETE NO ACTION ON UPDATE NO ACTION;

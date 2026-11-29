-- AlterTable
ALTER TABLE "Menu" ADD COLUMN     "nameEn" TEXT,
ADD COLUMN     "nameFr" TEXT;

-- AlterTable
ALTER TABLE "ModifierGroup" ADD COLUMN     "nameFr" TEXT;

-- AlterTable
ALTER TABLE "ModifierOption" ADD COLUMN     "nameFr" TEXT;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "nameFr" TEXT;

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "description" TEXT,
ADD COLUMN     "descriptionEn" TEXT,
ADD COLUMN     "descriptionFr" TEXT,
ADD COLUMN     "nameEn" TEXT,
ADD COLUMN     "nameFr" TEXT;

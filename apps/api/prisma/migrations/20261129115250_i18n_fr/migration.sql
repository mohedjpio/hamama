-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "nameFr" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "descriptionFr" TEXT,
ADD COLUMN     "nameFr" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'ar';

-- Turn the fixed ProductCondition enum into an admin-managed table (like categories).
-- Products keep storing the same code ("NEW", "LIKE_NEW", ...), now as a foreign key to conditions.code.

-- CreateTable
CREATE TABLE "conditions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "conditions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conditions_code_key" ON "conditions"("code");

-- Seed the five conditions that existed as enum values, in their original order.
INSERT INTO "conditions" ("id", "code", "name", "sort_order", "updated_at") VALUES
    (gen_random_uuid(), 'NEW',      'New',      1, CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'LIKE_NEW', 'Like new', 2, CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'GOOD',     'Good',     3, CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'FAIR',     'Fair',     4, CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'POOR',     'Poor',     5, CURRENT_TIMESTAMP);

-- AlterTable: keep every product's condition, converting enum -> text in place.
ALTER TABLE "products" ALTER COLUMN "condition" TYPE TEXT USING "condition"::text;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_condition_fkey" FOREIGN KEY ("condition") REFERENCES "conditions"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- DropEnum
DROP TYPE "ProductCondition";

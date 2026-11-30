DO $$ BEGIN
  CREATE TYPE "FulfillmentMode" AS ENUM ('PICKUP_ONLY', 'DELIVERY_ONLY', 'BOTH');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "seller_profiles"
  ADD COLUMN IF NOT EXISTS "fulfillment_mode" "FulfillmentMode" NOT NULL DEFAULT 'BOTH';

CREATE TABLE "contact_inquiries" (
    "inquiry_id" SERIAL NOT NULL,
    "animal_id" INTEGER,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "contact_inquiries_pkey" PRIMARY KEY ("inquiry_id"),
    CONSTRAINT "contact_inquiries_animal_id_fkey" FOREIGN KEY ("animal_id")
        REFERENCES "animals"("animal_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "contact_inquiries_animal_id_idx" ON "contact_inquiries"("animal_id");
CREATE INDEX "contact_inquiries_created_at_inquiry_id_idx" ON "contact_inquiries"("created_at", "inquiry_id");

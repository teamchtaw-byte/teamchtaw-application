-- Salles saisies par l'admin, et salle choisie pour chaque horaire.
CREATE TABLE "Room" (
  "id" UUID NOT NULL,
  "name" VARCHAR(60) NOT NULL,
  CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Room_name_key" ON "Room"(LOWER("name"));
ALTER TABLE "PollOption" ADD COLUMN "room" VARCHAR(60);

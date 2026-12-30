-- Un élève peut réserver plusieurs horaires d'une même séance.
UPDATE "Poll" SET "singleChoice" = false WHERE "type" = 'SESSION';

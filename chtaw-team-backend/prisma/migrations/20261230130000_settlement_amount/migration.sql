-- Montant saisi par l'admin pour une séance (millimes). Vide : le prix, ou 0 si non payée.
ALTER TABLE "SessionSettlement" ADD COLUMN "amount" INTEGER;

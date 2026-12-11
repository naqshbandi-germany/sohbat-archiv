-- eigener Schritt: ein neuer Enum-Wert ist erst nach dem Commit nutzbar
UPDATE "Benutzer" SET "rolle" = 'SUPERADMIN' WHERE "rolle" = 'ADMIN';

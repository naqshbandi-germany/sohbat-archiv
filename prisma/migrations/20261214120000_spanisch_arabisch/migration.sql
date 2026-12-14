-- Archivsprachen Spanisch und Arabisch
CREATE OR REPLACE FUNCTION suche_konfig(sprache text) RETURNS regconfig
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE sprache
    WHEN 'de' THEN 'german'::regconfig
    WHEN 'en' THEN 'english'::regconfig
    WHEN 'tr' THEN 'turkish'::regconfig
    WHEN 'fr' THEN 'french'::regconfig
    WHEN 'it' THEN 'italian'::regconfig
    WHEN 'es' THEN 'spanish'::regconfig
    WHEN 'ar' THEN 'arabic'::regconfig
    ELSE 'simple'::regconfig
  END
$$;
ALTER TABLE "Schlagwort" ADD COLUMN "es" TEXT NOT NULL DEFAULT '', ADD COLUMN "ar" TEXT NOT NULL DEFAULT '';
UPDATE "Schlagwort" SET "es" = 'Corazón', "ar" = 'القلب' WHERE "slug" = 'herz';
UPDATE "Schlagwort" SET "es" = 'Nafs (ego)', "ar" = 'النفس' WHERE "slug" = 'nafs';
UPDATE "Schlagwort" SET "es" = 'Amor', "ar" = 'المحبة' WHERE "slug" = 'liebe';
UPDATE "Schlagwort" SET "es" = 'Dhikr', "ar" = 'الذكر' WHERE "slug" = 'dhikr';
UPDATE "Schlagwort" SET "es" = 'El Sheikh como guía', "ar" = 'الشيخ المرشد' WHERE "slug" = 'sheikh';
UPDATE "Schlagwort" SET "es" = 'Mawlana Sheikh Nazim', "ar" = 'مولانا الشيخ ناظم' WHERE "slug" = 'mawlana';
UPDATE "Schlagwort" SET "es" = 'El Profeta ﷺ', "ar" = 'النبي ﷺ' WHERE "slug" = 'prophet';
UPDATE "Schlagwort" SET "es" = 'Corán', "ar" = 'القرآن' WHERE "slug" = 'quran';
UPDATE "Schlagwort" SET "es" = 'Oración', "ar" = 'الصلاة' WHERE "slug" = 'gebet';
UPDATE "Schlagwort" SET "es" = 'Fe y duda', "ar" = 'الإيمان والشك' WHERE "slug" = 'glaube';
UPDATE "Schlagwort" SET "es" = 'Paciencia', "ar" = 'الصبر' WHERE "slug" = 'geduld';
UPDATE "Schlagwort" SET "es" = 'Gratitud', "ar" = 'الشكر' WHERE "slug" = 'dankbarkeit';
UPDATE "Schlagwort" SET "es" = 'Humildad', "ar" = 'التواضع' WHERE "slug" = 'demut';
UPDATE "Schlagwort" SET "es" = 'Orgullo y arrogancia', "ar" = 'الكبر والغرور' WHERE "slug" = 'stolz';
UPDATE "Schlagwort" SET "es" = 'Buen carácter', "ar" = 'حسن الخلق' WHERE "slug" = 'charakter';
UPDATE "Schlagwort" SET "es" = 'Adab', "ar" = 'الأدب' WHERE "slug" = 'adab';
UPDATE "Schlagwort" SET "es" = 'Arrepentimiento y perdón', "ar" = 'التوبة والمغفرة' WHERE "slug" = 'reue';
UPDATE "Schlagwort" SET "es" = 'Misericordia', "ar" = 'الرحمة' WHERE "slug" = 'barmherzigkeit';
UPDATE "Schlagwort" SET "es" = 'Confianza en Allah', "ar" = 'التوكل على الله' WHERE "slug" = 'vertrauen';
UPDATE "Schlagwort" SET "es" = 'Servicio', "ar" = 'الخدمة' WHERE "slug" = 'dienen';
UPDATE "Schlagwort" SET "es" = 'Pruebas de la vida', "ar" = 'ابتلاءات الحياة' WHERE "slug" = 'pruefungen';
UPDATE "Schlagwort" SET "es" = 'Muerte y más allá', "ar" = 'الموت والآخرة' WHERE "slug" = 'tod';
UPDATE "Schlagwort" SET "es" = 'Dunya (este mundo)', "ar" = 'الدنيا' WHERE "slug" = 'dunya';
UPDATE "Schlagwort" SET "es" = 'Últimos tiempos', "ar" = 'آخر الزمان' WHERE "slug" = 'endzeit';
UPDATE "Schlagwort" SET "es" = 'Paz interior', "ar" = 'السكينة والسلام الداخلي' WHERE "slug" = 'frieden';
UPDATE "Schlagwort" SET "es" = 'Conocimiento de sí mismo', "ar" = 'معرفة النفس' WHERE "slug" = 'selbsterkenntnis';
UPDATE "Schlagwort" SET "es" = 'Tariqa Naqshbandi', "ar" = 'الطريقة النقشبندية' WHERE "slug" = 'tariqa';
UPDATE "Schlagwort" SET "es" = 'Ramadán y ayuno', "ar" = 'رمضان والصيام' WHERE "slug" = 'ramadan';
UPDATE "Schlagwort" SET "es" = 'Familia e hijos', "ar" = 'الأسرة والأولاد' WHERE "slug" = 'familie';
UPDATE "Schlagwort" SET "es" = 'Comunidad', "ar" = 'الجماعة' WHERE "slug" = 'gemeinschaft';
UPDATE "Schlagwort" SET "es" = 'Conocimiento', "ar" = 'العلم' WHERE "slug" = 'wissen';
-- selbst angelegte Schlagworte ohne Übersetzung: vorerst englischer Name
UPDATE "Schlagwort" SET "es" = "en" WHERE "es" = '';
UPDATE "Schlagwort" SET "ar" = "en" WHERE "ar" = '';

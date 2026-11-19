-- Ejecutar primero en una rama de desarrollo de Neon, antes del despliegue.
BEGIN;

ALTER TABLE public.situations ADD COLUMN IF NOT EXISTS youtube_url text;

-- La PK, las claves foráneas y los índices se conservan.
DO $migration$
DECLARE
  existing_rule text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO existing_rule
    FROM pg_constraint
    WHERE conrelid = 'public.situation_options'::regclass
      AND conname = 'situation_options_option_index_check';
  IF existing_rule = 'CHECK (((option_index >= 0) AND (option_index < 8)))' THEN
    ALTER TABLE public.situation_options DROP CONSTRAINT situation_options_option_index_check;
  ELSIF existing_rule = 'CHECK ((option_index >= 0))' THEN
    RETURN;
  ELSIF existing_rule IS NOT NULL THEN
    RAISE EXCEPTION 'La restricción actual difiere de la exportada. Revisa su definición.';
  END IF;
  ALTER TABLE public.situation_options
    ADD CONSTRAINT situation_options_option_index_check CHECK (option_index >= 0);
END
$migration$;
COMMIT;

-- Verificación: text, nullable YES; índice no negativo, sin límite de ocho.
SELECT data_type, is_nullable FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'situations' AND column_name = 'youtube_url';
SELECT pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid = 'public.situation_options'::regclass AND conname = 'situation_options_option_index_check';

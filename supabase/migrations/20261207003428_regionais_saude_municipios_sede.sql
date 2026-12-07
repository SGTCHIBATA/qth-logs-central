-- ============================================================================
-- MIGRATION: Municípios componentes e Município Sede nas Regionais de Saúde
-- ============================================================================

ALTER TABLE public.regionais_saude
  ADD COLUMN IF NOT EXISTS municipio_sede text NULL;

ALTER TABLE public.regionais_saude
  ADD COLUMN IF NOT EXISTS municipios text[] NOT NULL DEFAULT '{}'::text[];

-- Normaliza registros existentes em maiúsculas e garante que o municipio_sede esteja na lista de municipios
UPDATE public.regionais_saude
   SET municipio_sede = NULLIF(upper(trim(municipio_sede)), ''),
       municipios = ARRAY(
         SELECT DISTINCT upper(trim(m))
           FROM unnest(coalesce(municipios, '{}'::text[])) AS m
          WHERE trim(m) <> ''
          ORDER BY 1
       );

UPDATE public.regionais_saude
   SET municipios = array_append(municipios, municipio_sede)
 WHERE municipio_sede IS NOT NULL
   AND NOT (municipio_sede = ANY(municipios));

-- Garante que, se municipio_sede estiver informado, ele conste no array municipios
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_regionais_saude_sede_nos_municipios'
  ) THEN
    ALTER TABLE public.regionais_saude
      ADD CONSTRAINT chk_regionais_saude_sede_nos_municipios
      CHECK (
        municipio_sede IS NULL
        OR municipio_sede = ANY(municipios)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_regionais_saude_municipios_gin
  ON public.regionais_saude USING GIN (municipios);

CREATE INDEX IF NOT EXISTS idx_regionais_saude_municipio_sede
  ON public.regionais_saude (upper(trim(uf)), upper(trim(municipio_sede)));
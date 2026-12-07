-- ============================================================================
-- MIGRATION: Regionais de Saúde, Bases Operacionais e Frota (Próprios / Externos / Pool por UF)
-- ============================================================================

-- 1. TABELA: REGIONAIS DE SAÚDE POR UF (cadastro exclusivo do gestor master)
CREATE TABLE IF NOT EXISTS public.regionais_saude (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uf text NOT NULL CHECK (char_length(trim(uf)) = 2),
  nome text NOT NULL CHECK (char_length(trim(nome)) > 0),
  codigo text NULL,
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_regionais_saude_uf_nome_unico
  ON public.regionais_saude (upper(trim(uf)), upper(trim(nome)));

CREATE INDEX IF NOT EXISTS idx_regionais_saude_uf
  ON public.regionais_saude (upper(trim(uf)));

-- 2. VÍNCULO OPCIONAL DE REGIONAL DE SAÚDE NA TABELA INSTITUIÇÕES
ALTER TABLE public.instituicoes
  ADD COLUMN IF NOT EXISTS regional_saude_id uuid NULL
  REFERENCES public.regionais_saude(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_instituicoes_regional_saude_id
  ON public.instituicoes (regional_saude_id);

-- 3. TABELA: BASES OPERACIONAIS (cadastro prévio por coordenadores/gestores e master)
CREATE TABLE IF NOT EXISTS public.bases_operacionais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instituicao_id uuid NOT NULL REFERENCES public.instituicoes(id) ON DELETE RESTRICT,
  regional_saude_id uuid NULL REFERENCES public.regionais_saude(id) ON DELETE SET NULL,
  nome text NOT NULL CHECK (char_length(trim(nome)) > 0),
  central_regulacao text NULL,
  sede text NULL,
  cep text NULL,
  logradouro text NULL,
  numero text NULL,
  bairro text NULL,
  cidade text NOT NULL CHECK (char_length(trim(cidade)) > 0),
  uf text NOT NULL CHECK (char_length(trim(uf)) = 2),
  latitude numeric(10, 7) NULL,
  longitude numeric(10, 7) NULL,
  ativa boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bases_operacionais_inst_nome_unico
  ON public.bases_operacionais (instituicao_id, upper(trim(nome)));

CREATE INDEX IF NOT EXISTS idx_bases_operacionais_instituicao
  ON public.bases_operacionais (instituicao_id);

CREATE INDEX IF NOT EXISTS idx_bases_operacionais_uf_cidade
  ON public.bases_operacionais (upper(trim(uf)), upper(trim(cidade)));

-- 4. COLUNAS DE CONTROLE DE FROTA NA TABELA VIATURAS
ALTER TABLE public.viaturas
  ADD COLUMN IF NOT EXISTS recurso_externo boolean NOT NULL DEFAULT false;

ALTER TABLE public.viaturas
  ADD COLUMN IF NOT EXISTS cadastrado_por_instituicao_id uuid NULL
  REFERENCES public.instituicoes(id) ON DELETE SET NULL;

ALTER TABLE public.viaturas
  ADD COLUMN IF NOT EXISTS compartilhado_pool boolean NOT NULL DEFAULT false;

ALTER TABLE public.viaturas
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;

ALTER TABLE public.viaturas
  ADD COLUMN IF NOT EXISTS base_id uuid NULL
  REFERENCES public.bases_operacionais(id) ON DELETE SET NULL;

-- Preenche cadastrado_por_instituicao_id nos registros antigos que ainda não têm
UPDATE public.viaturas
   SET cadastrado_por_instituicao_id = instituicao_id
 WHERE cadastrado_por_instituicao_id IS NULL
   AND instituicao_id IS NOT NULL;

-- Garante que recursos externos nunca fiquem marcados como compartilhados na pool
UPDATE public.viaturas
   SET compartilhado_pool = false
 WHERE recurso_externo = true
   AND compartilhado_pool = true;

-- Constraint de integridade: externo não participa da pool e precisa ter instituição vinculada/cadastrante
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_viaturas_externo_sem_pool'
  ) THEN
    ALTER TABLE public.viaturas
      ADD CONSTRAINT chk_viaturas_externo_sem_pool
      CHECK (NOT (recurso_externo = true AND compartilhado_pool = true));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_viaturas_instituicao_ativo
  ON public.viaturas (instituicao_id, ativo);

CREATE INDEX IF NOT EXISTS idx_viaturas_pool_uf
  ON public.viaturas (compartilhado_pool, upper(trim(estado)))
  WHERE compartilhado_pool = true AND ativo = true;

CREATE INDEX IF NOT EXISTS idx_viaturas_cadastrado_por
  ON public.viaturas (cadastrado_por_instituicao_id);

CREATE INDEX IF NOT EXISTS idx_viaturas_base_id
  ON public.viaturas (base_id);

-- 5. FUNÇÃO AUXILIAR PARA DESCOBRIR A UF DA INSTITUIÇÃO DO USUÁRIO LOGADO
CREATE OR REPLACE FUNCTION public.fn_minha_uf_instituicao()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT upper(trim(i.uf))
    FROM public.instituicoes i
   WHERE i.id = public.fn_minha_instituicao_id()
   LIMIT 1;
$$;

-- 6. RLS: REGIONAIS DE SAÚDE
ALTER TABLE public.regionais_saude ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "regionais_saude_leitura_autenticados" ON public.regionais_saude;
CREATE POLICY "regionais_saude_leitura_autenticados"
  ON public.regionais_saude
  FOR SELECT
  TO authenticated
  USING (
    public.fn_eh_platform_owner()
    OR (
      ativa = true
      AND (
        public.fn_minha_uf_instituicao() IS NULL
        OR upper(trim(uf)) = public.fn_minha_uf_instituicao()
      )
    )
  );

DROP POLICY IF EXISTS "regionais_saude_gestao_master" ON public.regionais_saude;
CREATE POLICY "regionais_saude_gestao_master"
  ON public.regionais_saude
  FOR ALL
  TO authenticated
  USING (public.fn_eh_platform_owner())
  WITH CHECK (public.fn_eh_platform_owner());

-- 7. RLS: BASES OPERACIONAIS
ALTER TABLE public.bases_operacionais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bases_operacionais_leitura" ON public.bases_operacionais;
CREATE POLICY "bases_operacionais_leitura"
  ON public.bases_operacionais
  FOR SELECT
  TO authenticated
  USING (
    public.fn_eh_platform_owner()
    OR instituicao_id = public.fn_minha_instituicao_id()
    OR (
      ativa = true
      AND public.fn_minha_uf_instituicao() IS NOT NULL
      AND upper(trim(uf)) = public.fn_minha_uf_instituicao()
    )
  );

DROP POLICY IF EXISTS "bases_operacionais_gestao" ON public.bases_operacionais;
CREATE POLICY "bases_operacionais_gestao"
  ON public.bases_operacionais
  FOR ALL
  TO authenticated
  USING (
    public.fn_eh_platform_owner()
    OR (
      instituicao_id = public.fn_minha_instituicao_id()
      AND upper(coalesce(public.meu_cargo(), '')) IN ('GESTOR', 'COORDENADOR', 'ADMIN')
    )
  )
  WITH CHECK (
    public.fn_eh_platform_owner()
    OR (
      instituicao_id = public.fn_minha_instituicao_id()
      AND upper(coalesce(public.meu_cargo(), '')) IN ('GESTOR', 'COORDENADOR', 'ADMIN')
    )
  );

-- 8. RLS: VIATURAS (remove policy aberta e aplica isolamento por instituição, externo e pool por UF)
ALTER TABLE public.viaturas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados acessam viaturas" ON public.viaturas;
DROP POLICY IF EXISTS "Viaturas: atualizacao operacional" ON public.viaturas;
DROP POLICY IF EXISTS "viaturas_isolamento_instituicao" ON public.viaturas;
DROP POLICY IF EXISTS "viaturas_leitura_escopo" ON public.viaturas;
DROP POLICY IF EXISTS "viaturas_insercao_escopo" ON public.viaturas;
DROP POLICY IF EXISTS "viaturas_edicao_escopo" ON public.viaturas;
DROP POLICY IF EXISTS "viaturas_exclusao_escopo" ON public.viaturas;

CREATE POLICY "viaturas_leitura_escopo"
  ON public.viaturas
  FOR SELECT
  TO authenticated
  USING (
    public.fn_eh_platform_owner()
    OR (
      public.fn_minha_instituicao_id() IS NOT NULL
      AND (
        -- Recursos próprios ou externos vinculados à instituição do usuário
        instituicao_id = public.fn_minha_instituicao_id()
        OR cadastrado_por_instituicao_id = public.fn_minha_instituicao_id()
        -- Pool compartilhada: somente recursos próprios ativos da mesma UF
        OR (
          compartilhado_pool = true
          AND recurso_externo = false
          AND ativo = true
          AND public.fn_minha_uf_instituicao() IS NOT NULL
          AND upper(trim(estado)) = public.fn_minha_uf_instituicao()
        )
      )
    )
  );

CREATE POLICY "viaturas_insercao_escopo"
  ON public.viaturas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.fn_eh_platform_owner()
    OR (
      public.fn_minha_instituicao_id() IS NOT NULL
      AND instituicao_id = public.fn_minha_instituicao_id()
      AND coalesce(cadastrado_por_instituicao_id, public.fn_minha_instituicao_id()) = public.fn_minha_instituicao_id()
      AND NOT (recurso_externo = true AND compartilhado_pool = true)
      AND upper(coalesce(public.meu_cargo(), '')) IN ('GESTOR', 'COORDENADOR', 'ADMIN')
    )
  );

CREATE POLICY "viaturas_edicao_escopo"
  ON public.viaturas
  FOR UPDATE
  TO authenticated
  USING (
    public.fn_eh_platform_owner()
    OR (
      public.fn_minha_instituicao_id() IS NOT NULL
      AND (
        instituicao_id = public.fn_minha_instituicao_id()
        OR cadastrado_por_instituicao_id = public.fn_minha_instituicao_id()
      )
      AND upper(coalesce(public.meu_cargo(), '')) IN ('GESTOR', 'COORDENADOR', 'RADIO OPERADOR', 'TRIPULANTE', 'ADMIN')
    )
  )
  WITH CHECK (
    public.fn_eh_platform_owner()
    OR (
      public.fn_minha_instituicao_id() IS NOT NULL
      AND (
        instituicao_id = public.fn_minha_instituicao_id()
        OR cadastrado_por_instituicao_id = public.fn_minha_instituicao_id()
      )
      AND NOT (recurso_externo = true AND compartilhado_pool = true)
    )
  );

CREATE POLICY "viaturas_exclusao_escopo"
  ON public.viaturas
  FOR DELETE
  TO authenticated
  USING (
    public.fn_eh_platform_owner()
    OR (
      public.fn_minha_instituicao_id() IS NOT NULL
      AND (
        instituicao_id = public.fn_minha_instituicao_id()
        OR cadastrado_por_instituicao_id = public.fn_minha_instituicao_id()
      )
      AND upper(coalesce(public.meu_cargo(), '')) IN ('GESTOR', 'COORDENADOR', 'ADMIN')
    )
  );
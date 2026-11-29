-- 1. Colunas de controle de leitura e aceite do condutor em ocorrencia_viaturas
ALTER TABLE public.ocorrencia_viaturas
  ADD COLUMN IF NOT EXISTS lido_por jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS aceito_condutor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aceito_em timestamptz,
  ADD COLUMN IF NOT EXISTS aceito_por text;

-- 2. RPC para buscar acionamento ativo da viatura + PIN único do plantão ativo (web e app)
CREATE OR REPLACE FUNCTION public.buscar_acionamento_ativo_viatura(
  p_viatura_id uuid,
  p_prefixo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vtr record;
  v_plantao record;
  v_empenho record;
  v_oc record;
BEGIN
  SELECT id, prefixo, instituicao_id
    INTO v_vtr
    FROM public.viaturas
   WHERE (p_viatura_id IS NOT NULL AND id = p_viatura_id)
      OR (
           p_prefixo IS NOT NULL
           AND trim(p_prefixo) <> ''
           AND regexp_replace(upper(trim(prefixo)), '\s+', '', 'g') = regexp_replace(upper(trim(p_prefixo)), '\s+', '', 'g')
         )
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ativo', false);
  END IF;

  -- Busca o PIN único do plantão ATIVO desta viatura (mesmo PIN gerado no web ou no app)
  SELECT id, pin_acesso, status, turno_label
    INTO v_plantao
    FROM public.viatura_plantoes
   WHERE viatura_id = v_vtr.id
     AND upper(trim(coalesce(status, ''))) = 'ATIVO'
   ORDER BY iniciado_em DESC NULLS LAST, criado_em DESC NULLS LAST
   LIMIT 1;

  -- Busca o empenho mais recente não encerrado/QTA para a viatura
  SELECT *
    INTO v_empenho
    FROM public.ocorrencia_viaturas
   WHERE viatura_id = v_vtr.id
     AND upper(trim(coalesce(status_empenho, ''))) NOT IN ('QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA')
   ORDER BY criado_em DESC NULLS LAST, id DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ativo', false,
      'viatura_id', v_vtr.id,
      'prefixo', upper(trim(v_vtr.prefixo)),
      'plantao_id', coalesce(v_plantao.id::text, ''),
      'pin_acesso', coalesce(v_plantao.pin_acesso, '')
    );
  END IF;

  SELECT *
    INTO v_oc
    FROM public.ocorrencias
   WHERE id = v_empenho.ocorrencia_id
   LIMIT 1;

  RETURN jsonb_build_object(
    'ativo', true,
    'empenho_id', v_empenho.id,
    'ocorrencia_id', v_empenho.ocorrencia_id,
    'viatura_id', v_vtr.id,
    'prefixo', upper(trim(v_vtr.prefixo)),
    'instituicao_id', v_vtr.instituicao_id,
    'plantao_id', coalesce(v_plantao.id::text, ''),
    'pin_acesso', coalesce(v_plantao.pin_acesso, ''),
    'status_empenho', coalesce(v_empenho.status_empenho, 'ACIONADA'),
    'aceito_condutor', coalesce(v_empenho.aceito_condutor, false),
    'lido_por', coalesce(v_empenho.lido_por, '[]'::jsonb),
    'direcionamento_solicitacao', v_empenho.direcionamento_solicitacao,
    'numero_ocorrencia', coalesce(v_oc.numero_ocorrencia, ''),
    'tipo_atendimento', coalesce(v_oc.tipo_atendimento, 'PRIMÁRIO'),
    'tipo_local', coalesce(v_oc.tipo_local, ''),
    'motivo', coalesce(v_oc.motivo, ''),
    'prioridade', coalesce(v_oc.prioridade, ''),
    'via1', coalesce(v_oc.via1, ''),
    'via2', coalesce(v_oc.via2, ''),
    'numero_end', coalesce(v_oc.numero_end, v_oc.numero, ''),
    'bairro', coalesce(v_oc.bairro, ''),
    'cidade', coalesce(v_oc.cidade, v_oc.cidade_urb, ''),
    'estado', coalesce(v_oc.estado, v_oc.uf, 'PR'),
    'ponto_referencia', coalesce(v_oc.ponto_referencia, ''),
    'rodovia_jurisdicao', coalesce(v_oc.rodovia_jurisdicao, ''),
    'rodovia_codigo', coalesce(v_oc.rodovia_codigo, ''),
    'rodovia_km', coalesce(v_oc.rodovia_km, ''),
    'origem_instituicao', coalesce(v_oc.origem_instituicao, ''),
    'origem_rua', coalesce(v_oc.origem_rua, ''),
    'origem_numero', coalesce(v_oc.origem_numero, ''),
    'origem_bairro', coalesce(v_oc.origem_bairro, ''),
    'origem_cidade', coalesce(v_oc.origem_cidade, ''),
    'origem_uf', coalesce(v_oc.origem_uf, 'PR'),
    'destino_instituicao', coalesce(v_oc.destino_instituicao, ''),
    'destino_rua', coalesce(v_oc.destino_rua, ''),
    'destino_numero', coalesce(v_oc.destino_numero, ''),
    'destino_bairro', coalesce(v_oc.destino_bairro, ''),
    'destino_cidade', coalesce(v_oc.destino_cidade, ''),
    'destino_uf', coalesce(v_oc.destino_uf, 'PR'),
    'nome_paciente', coalesce(v_oc.nome_paciente, v_oc.paciente_nome, ''),
    'idade_paciente', coalesce(v_oc.idade_paciente, ''),
    'sexo_paciente', coalesce(v_oc.sexo_paciente, ''),
    'quadro_clinico', coalesce(v_oc.quadro_clinico, ''),
    'conduta_regulacao', coalesce(v_oc.conduta_regulacao, ''),
    'observacao', coalesce(v_oc.observacao, v_oc.observacao_radio, '')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.buscar_acionamento_ativo_viatura(uuid, text) TO anon, authenticated;

-- 3. RPC para registrar que um integrante leu/silenciou o alerta no aparelho dele (sem aceitar pela VTR)
CREATE OR REPLACE FUNCTION public.registrar_leitura_acionamento_viatura(
  p_empenho_id uuid,
  p_participante_label text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_label text := upper(trim(coalesce(p_participante_label, 'TRIPULANTE')));
  v_novo jsonb;
BEGIN
  IF p_empenho_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT coalesce(lido_por, '[]'::jsonb) || jsonb_build_object(
           'quem', v_label,
           'lido_em', now()
         )
    INTO v_novo
    FROM public.ocorrencia_viaturas
   WHERE id = p_empenho_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.ocorrencia_viaturas
     SET lido_por = v_novo
   WHERE id = p_empenho_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.registrar_leitura_acionamento_viatura(uuid, text) TO anon, authenticated;

-- 4. RPC para aceite exclusivo do Condutor
CREATE OR REPLACE FUNCTION public.aceitar_acionamento_viatura(
  p_empenho_id uuid,
  p_condutor_nome text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_empenho_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.ocorrencia_viaturas
     SET aceito_condutor = true,
         aceito_em = now(),
         aceito_por = upper(trim(coalesce(p_condutor_nome, 'CONDUTOR'))),
         status_empenho = CASE
           WHEN upper(trim(coalesce(status_empenho, ''))) = 'ACIONADA' THEN 'EMPENHADA'
           ELSE status_empenho
         END
   WHERE id = p_empenho_id;

  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.aceitar_acionamento_viatura(uuid, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
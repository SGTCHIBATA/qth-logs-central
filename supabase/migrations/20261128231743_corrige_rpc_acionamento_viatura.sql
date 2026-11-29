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
  v_oc_json jsonb := '{}'::jsonb;
  v_prefixo_norm text;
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
    RETURN jsonb_build_object('ativo', false, 'motivo_debug', 'VTR_NAO_ENCONTRADA');
  END IF;

  v_prefixo_norm := regexp_replace(upper(trim(v_vtr.prefixo)), '\s+', '', 'g');

  SELECT id, pin_acesso, status, turno_label
    INTO v_plantao
    FROM public.viatura_plantoes
   WHERE viatura_id = v_vtr.id
     AND upper(trim(coalesce(status, ''))) = 'ATIVO'
   ORDER BY iniciado_em DESC NULLS LAST, criado_em DESC NULLS LAST
   LIMIT 1;

  SELECT *
    INTO v_empenho
    FROM public.ocorrencia_viaturas
   WHERE (
           viatura_id = v_vtr.id
           OR regexp_replace(upper(trim(coalesce(prefixo, ''))), '\s+', '', 'g') = v_prefixo_norm
         )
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

  SELECT to_jsonb(o)
    INTO v_oc_json
    FROM public.ocorrencias o
   WHERE o.id = v_empenho.ocorrencia_id
   LIMIT 1;

  v_oc_json := coalesce(v_oc_json, '{}'::jsonb);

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
    'direcionamento_solicitacao', to_jsonb(v_empenho)->'direcionamento_solicitacao',
    'numero_ocorrencia', coalesce(v_oc_json->>'numero_ocorrencia', v_oc_json->>'numero', ''),
    'tipo_atendimento', coalesce(v_oc_json->>'tipo_atendimento', 'PRIMÁRIO'),
    'tipo_local', coalesce(v_oc_json->>'tipo_local', ''),
    'motivo', coalesce(v_oc_json->>'motivo', ''),
    'prioridade', coalesce(v_oc_json->>'prioridade', ''),
    'via1', coalesce(v_oc_json->>'via1', v_oc_json->>'rua', v_oc_json->>'endereco', ''),
    'via2', coalesce(v_oc_json->>'via2', v_oc_json->>'cruzamento', ''),
    'numero_end', coalesce(v_oc_json->>'numero_end', v_oc_json->>'numero', ''),
    'bairro', coalesce(v_oc_json->>'bairro', ''),
    'cidade', coalesce(v_oc_json->>'cidade', v_oc_json->>'cidade_urb', ''),
    'estado', coalesce(v_oc_json->>'estado', v_oc_json->>'uf', 'PR'),
    'ponto_referencia', coalesce(v_oc_json->>'ponto_referencia', ''),
    'rodovia_jurisdicao', coalesce(v_oc_json->>'rodovia_jurisdicao', ''),
    'rodovia_codigo', coalesce(v_oc_json->>'rodovia_codigo', ''),
    'rodovia_km', coalesce(v_oc_json->>'rodovia_km', ''),
    'origem_instituicao', coalesce(v_oc_json->>'origem_instituicao', ''),
    'origem_rua', coalesce(v_oc_json->>'origem_rua', ''),
    'origem_numero', coalesce(v_oc_json->>'origem_numero', ''),
    'origem_bairro', coalesce(v_oc_json->>'origem_bairro', ''),
    'origem_cidade', coalesce(v_oc_json->>'origem_cidade', ''),
    'origem_uf', coalesce(v_oc_json->>'origem_uf', 'PR'),
    'destino_instituicao', coalesce(v_oc_json->>'destino_instituicao', ''),
    'destino_rua', coalesce(v_oc_json->>'destino_rua', ''),
    'destino_numero', coalesce(v_oc_json->>'destino_numero', ''),
    'destino_bairro', coalesce(v_oc_json->>'destino_bairro', ''),
    'destino_cidade', coalesce(v_oc_json->>'destino_cidade', ''),
    'destino_uf', coalesce(v_oc_json->>'destino_uf', 'PR'),
    'nome_paciente', coalesce(v_oc_json->>'nome_paciente', v_oc_json->>'paciente_nome', ''),
    'idade_paciente', coalesce(v_oc_json->>'idade_paciente', ''),
    'sexo_paciente', coalesce(v_oc_json->>'sexo_paciente', ''),
    'quadro_clinico', coalesce(v_oc_json->>'quadro_clinico', ''),
    'conduta_regulacao', coalesce(v_oc_json->>'conduta_regulacao', ''),
    'observacao', coalesce(v_oc_json->>'observacao', v_oc_json->>'observacao_radio', '')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.buscar_acionamento_ativo_viatura(uuid, text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
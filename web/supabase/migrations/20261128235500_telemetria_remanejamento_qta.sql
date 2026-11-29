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
  v_empenho_anterior record;
  v_ultimo_geral record;
  v_oc_json jsonb := '{}'::jsonb;
  v_oc_ant_json jsonb := '{}'::jsonb;
  v_prefixo_norm text;
  v_qta_retorno boolean := false;
  v_km_ref text := '';
BEGIN
  SELECT id, prefixo, instituicao_id, km_atual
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
    RETURN jsonb_build_object(
      'ativo', false,
      'motivo_debug', 'VTR_NAO_ENCONTRADA',
      'qta_retorno_base', false
    );
  END IF;

  v_prefixo_norm := regexp_replace(upper(trim(v_vtr.prefixo)), '\s+', '', 'g');
  v_km_ref := coalesce(v_vtr.km_atual::text, '');

  SELECT id, pin_acesso, status, turno_label
    INTO v_plantao
    FROM public.viatura_plantoes
   WHERE viatura_id = v_vtr.id
     AND upper(trim(coalesce(status, ''))) = 'ATIVO'
   ORDER BY iniciado_em DESC NULLS LAST, id DESC
   LIMIT 1;

  SELECT *
    INTO v_empenho
    FROM public.ocorrencia_viaturas
   WHERE (
           viatura_id = v_vtr.id
           OR regexp_replace(upper(trim(coalesce(prefixo, ''))), '\s+', '', 'g') = v_prefixo_norm
         )
     AND upper(trim(coalesce(status_empenho, ''))) NOT IN ('QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA')
   ORDER BY criado_em DESC NULLS LAST, id DESC
   LIMIT 1;

  IF NOT FOUND THEN
    SELECT *
      INTO v_ultimo_geral
      FROM public.ocorrencia_viaturas
     WHERE (
             viatura_id = v_vtr.id
             OR regexp_replace(upper(trim(coalesce(prefixo, ''))), '\s+', '', 'g') = v_prefixo_norm
           )
     ORDER BY criado_em DESC NULLS LAST, id DESC
     LIMIT 1;

    IF FOUND AND upper(trim(coalesce(v_ultimo_geral.status_empenho, ''))) = 'QTA' THEN
      v_qta_retorno := true;
    END IF;

    RETURN jsonb_build_object(
      'ativo', false,
      'viatura_id', v_vtr.id,
      'prefixo', upper(trim(v_vtr.prefixo)),
      'plantao_id', coalesce(v_plantao.id::text, ''),
      'pin_acesso', coalesce(v_plantao.pin_acesso, ''),
      'qta_retorno_base', v_qta_retorno,
      'qta_ocorrencia_id', coalesce(v_ultimo_geral.ocorrencia_id::text, ''),
      'km_referencia_anterior', coalesce(nullif(trim(coalesce(v_ultimo_geral.km_saida, '')), ''), v_km_ref)
    );
  END IF;

  SELECT *
    INTO v_empenho_anterior
    FROM public.ocorrencia_viaturas
   WHERE id <> v_empenho.id
     AND (
           viatura_id = v_vtr.id
           OR regexp_replace(upper(trim(coalesce(prefixo, ''))), '\s+', '', 'g') = v_prefixo_norm
         )
     AND upper(trim(coalesce(status_empenho, ''))) NOT IN ('QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA')
   ORDER BY criado_em DESC NULLS LAST, id DESC
   LIMIT 1;

  IF FOUND THEN
    SELECT to_jsonb(oa)
      INTO v_oc_ant_json
      FROM public.ocorrencias oa
     WHERE oa.id = v_empenho_anterior.ocorrencia_id
     LIMIT 1;
    v_oc_ant_json := coalesce(v_oc_ant_json, '{}'::jsonb);

    v_km_ref := coalesce(
      nullif(trim(coalesce(v_empenho_anterior.km_chegada, '')), ''),
      nullif(trim(coalesce(v_empenho_anterior.km_saida, '')), ''),
      v_km_ref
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
    'qta_retorno_base', false,
    'empenho_anterior_id', coalesce(v_empenho_anterior.id::text, ''),
    'ocorrencia_anterior_id', coalesce(v_empenho_anterior.ocorrencia_id::text, ''),
    'numero_ocorrencia_anterior', coalesce(v_oc_ant_json->>'numero_ocorrencia', v_oc_ant_json->>'numero', ''),
    'km_referencia_anterior', v_km_ref,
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

CREATE OR REPLACE FUNCTION public.atualizar_telemetria_empenho_viatura(
  p_empenho_id uuid,
  p_status_empenho text DEFAULT NULL,
  p_km_saida text DEFAULT NULL,
  p_km_chegada text DEFAULT NULL,
  p_h_acionamento text DEFAULT NULL,
  p_h_saida_base text DEFAULT NULL,
  p_h_chegada_qth text DEFAULT NULL,
  p_h_saida_qth text DEFAULT NULL,
  p_h_chegada_saude text DEFAULT NULL,
  p_h_saida_saude text DEFAULT NULL,
  p_h_encerramento text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp record;
  v_status_final text;
  v_status_frota text;
  v_km_ref text;
BEGIN
  SELECT *
    INTO v_emp
    FROM public.ocorrencia_viaturas
   WHERE id = p_empenho_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'EMPENHO_NAO_ENCONTRADO');
  END IF;

  v_status_final := coalesce(
    nullif(upper(trim(coalesce(p_status_empenho, ''))), ''),
    upper(trim(coalesce(v_emp.status_empenho, 'EMPENHADA')))
  );

  UPDATE public.ocorrencia_viaturas
     SET status_empenho = v_status_final,
         km_saida = coalesce(nullif(trim(coalesce(p_km_saida, '')), ''), km_saida),
         km_chegada = coalesce(nullif(trim(coalesce(p_km_chegada, '')), ''), km_chegada),
         h_acionamento = coalesce(nullif(trim(coalesce(p_h_acionamento, '')), ''), h_acionamento),
         h_saida_base = coalesce(nullif(trim(coalesce(p_h_saida_base, '')), ''), h_saida_base),
         h_chegada_qth = coalesce(nullif(trim(coalesce(p_h_chegada_qth, '')), ''), h_chegada_qth),
         h_saida_qth = coalesce(nullif(trim(coalesce(p_h_saida_qth, '')), ''), h_saida_qth),
         h_chegada_saude = coalesce(nullif(trim(coalesce(p_h_chegada_saude, '')), ''), h_chegada_saude),
         h_saida_saude = coalesce(nullif(trim(coalesce(p_h_saida_saude, '')), ''), h_saida_saude),
         h_encerramento = coalesce(nullif(trim(coalesce(p_h_encerramento, '')), ''), h_encerramento),
         atualizado_em = now()
   WHERE id = p_empenho_id;

  v_status_frota := CASE
    WHEN v_status_final IN ('QTI BASE QAP', 'QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA')
      THEN 'DISPONIVEL'
    ELSE v_status_final
  END;

  v_km_ref := coalesce(
    nullif(regexp_replace(coalesce(p_km_chegada, ''), '[^0-9]', '', 'g'), ''),
    nullif(regexp_replace(coalesce(p_km_saida, ''), '[^0-9]', '', 'g'), '')
  );

  IF v_emp.viatura_id IS NOT NULL THEN
    IF v_km_ref IS NOT NULL THEN
      UPDATE public.viaturas
         SET status = v_status_frota,
             km_atual = v_km_ref
       WHERE id = v_emp.viatura_id;
    ELSE
      UPDATE public.viaturas
         SET status = v_status_frota
       WHERE id = v_emp.viatura_id;
    END IF;
  END IF;

  IF v_emp.ocorrencia_id IS NOT NULL THEN
    IF v_status_final IN ('NO QTH', 'QTI UNIDADE SAUDE', 'NA UNIDADE SAUDE') THEN
      UPDATE public.ocorrencias
         SET status_ocorrencia = CASE
               WHEN upper(trim(coalesce(status_ocorrencia, ''))) = 'FINALIZADA' THEN status_ocorrencia
               ELSE 'EM_ANDAMENTO'
             END,
             h_chegada_qth = CASE
               WHEN v_status_final = 'NO QTH' AND coalesce(trim(h_chegada_qth), '') = ''
                 THEN coalesce(nullif(trim(coalesce(p_h_chegada_qth, '')), ''), h_chegada_qth)
               ELSE h_chegada_qth
             END,
             h_chegada_saude = CASE
               WHEN v_status_final = 'NA UNIDADE SAUDE' AND coalesce(trim(h_chegada_saude), '') = ''
                 THEN coalesce(nullif(trim(coalesce(p_h_chegada_saude, '')), ''), h_chegada_saude)
               ELSE h_chegada_saude
             END,
             atualizado_em = now()
       WHERE id = v_emp.ocorrencia_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'empenho_id', p_empenho_id,
    'status_empenho', v_status_final,
    'status_frota', v_status_frota
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.concluir_remanejamento_com_km(
  p_empenho_novo_id uuid,
  p_empenho_anterior_id uuid DEFAULT NULL,
  p_km_atual text DEFAULT '',
  p_hora_atual text DEFAULT '',
  p_condutor_nome text DEFAULT 'CONDUTOR'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_novo record;
  v_ant record;
  v_restantes_ant int := 0;
  v_km_limpo text;
  v_hora_limpa text;
BEGIN
  SELECT *
    INTO v_novo
    FROM public.ocorrencia_viaturas
   WHERE id = p_empenho_novo_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'EMPENHO_NOVO_NAO_ENCONTRADO');
  END IF;

  v_km_limpo := trim(coalesce(p_km_atual, ''));
  v_hora_limpa := coalesce(nullif(trim(coalesce(p_hora_atual, '')), ''), to_char(now(), 'HH24:MI'));

  IF p_empenho_anterior_id IS NOT NULL THEN
    SELECT *
      INTO v_ant
      FROM public.ocorrencia_viaturas
     WHERE id = p_empenho_anterior_id
     LIMIT 1;

    IF FOUND THEN
      UPDATE public.ocorrencia_viaturas
         SET status_empenho = 'CONCLUIDA',
             km_chegada = CASE WHEN v_km_limpo <> '' THEN v_km_limpo ELSE km_chegada END,
             h_encerramento = coalesce(nullif(trim(coalesce(h_encerramento, '')), ''), v_hora_limpa),
             atualizado_em = now()
       WHERE id = v_ant.id;

      IF v_ant.ocorrencia_id IS NOT NULL THEN
        SELECT count(*)
          INTO v_restantes_ant
          FROM public.ocorrencia_viaturas
         WHERE ocorrencia_id = v_ant.ocorrencia_id
           AND id <> v_ant.id
           AND upper(trim(coalesce(status_empenho, ''))) NOT IN ('QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA');

        IF v_restantes_ant = 0 THEN
          UPDATE public.ocorrencias
             SET status_ocorrencia = 'PENDENTE',
                 atualizado_em = now()
           WHERE id = v_ant.ocorrencia_id
             AND upper(trim(coalesce(status_ocorrencia, ''))) <> 'FINALIZADA';
        END IF;
      END IF;
    END IF;
  END IF;

  UPDATE public.ocorrencia_viaturas
     SET status_empenho = 'EMPENHADA',
         aceito_condutor = true,
         km_saida = CASE WHEN v_km_limpo <> '' THEN v_km_limpo ELSE km_saida END,
         h_acionamento = coalesce(nullif(trim(coalesce(h_acionamento, '')), ''), v_hora_limpa),
         atualizado_em = now()
   WHERE id = v_novo.id;

  IF v_novo.viatura_id IS NOT NULL THEN
    IF v_km_limpo <> '' AND regexp_replace(v_km_limpo, '[^0-9]', '', 'g') <> '' THEN
      UPDATE public.viaturas
         SET status = 'EMPENHADA',
             km_atual = regexp_replace(v_km_limpo, '[^0-9]', '', 'g')
       WHERE id = v_novo.viatura_id;
    ELSE
      UPDATE public.viaturas
         SET status = 'EMPENHADA'
       WHERE id = v_novo.viatura_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'empenho_novo_id', v_novo.id,
    'empenho_anterior_id', coalesce(p_empenho_anterior_id::text, ''),
    'ocorrencia_anterior_aberta', true
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.buscar_acionamento_ativo_viatura(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atualizar_telemetria_empenho_viatura(uuid, text, text, text, text, text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.concluir_remanejamento_com_km(uuid, uuid, text, text, text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';

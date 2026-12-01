-- ============================================================================
-- MIGRAÇÃO: Harmonização de Status de Viaturas, Presença Online/Offline e QTA
-- ============================================================================

-- 1. Colunas idempotentes em viaturas, ocorrencia_viaturas e ocorrencias
ALTER TABLE public.viaturas
    ADD COLUMN IF NOT EXISTS possui_app boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS app_logado boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS ultimo_ping_em timestamptz;

ALTER TABLE public.ocorrencia_viaturas
    ADD COLUMN IF NOT EXISTS em_qta_orfao boolean NOT NULL DEFAULT false;

ALTER TABLE public.ocorrencias
    ADD COLUMN IF NOT EXISTS encerrada_com_qta_pendente boolean NOT NULL DEFAULT false;

-- 2. Remove sobrecarga duplicada antiga (7 argumentos) de assumir_plantao_viatura
DROP FUNCTION IF EXISTS public.assumir_plantao_viatura(
    uuid, jsonb, text, text, text, text, text
);

CREATE OR REPLACE FUNCTION public.assumir_plantao_viatura(
    p_viatura_id uuid,
    p_tripulacao jsonb,
    p_turno_label text DEFAULT NULL::text,
    p_device_uuid text DEFAULT NULL::text,
    p_plataforma text DEFAULT 'ANDROID'::text,
    p_push_token text DEFAULT NULL::text,
    p_criado_por_nome text DEFAULT NULL::text,
    p_origem text DEFAULT 'APP_CONDUTOR'::text,
    p_km_inicial text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_vtr record;
    v_empenho_ativo integer;
    v_plantao_anterior_id uuid;
    v_novo_plantao_id uuid;
    v_pin text;
    v_origem_norm text;
    v_km_limpo text;
BEGIN
    SELECT * INTO v_vtr FROM public.viaturas WHERE id = p_viatura_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Viatura não encontrada.';
    END IF;

    SELECT COUNT(*) INTO v_empenho_ativo
    FROM public.ocorrencia_viaturas
    WHERE viatura_id = p_viatura_id
      AND upper(coalesce(status_empenho, '')) NOT IN ('FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'QTA', 'ENCERRADA')
      AND coalesce(em_qta_orfao, false) = false;

    IF v_empenho_ativo > 0 THEN
        RAISE EXCEPTION 'Não é possível assumir novo plantão com ocorrência em andamento na viatura. Finalize ou dê QTA antes.';
    END IF;

    v_origem_norm := CASE
        WHEN upper(coalesce(p_origem, '')) = 'RADIO_OPERADOR' THEN 'RADIO_OPERADOR'
        ELSE 'APP_CONDUTOR'
    END;

    v_km_limpo := regexp_replace(coalesce(p_km_inicial, v_vtr.km_atual, ''), '\D', '', 'g');

    SELECT id INTO v_plantao_anterior_id
    FROM public.viatura_plantoes
    WHERE viatura_id = p_viatura_id AND status = 'ATIVO'
    ORDER BY iniciado_em DESC
    LIMIT 1;

    IF v_plantao_anterior_id IS NOT NULL THEN
        UPDATE public.viatura_plantoes
        SET status = 'ENCERRADO',
            encerrado_em = now(),
            encerrado_por_nome = upper(coalesce(p_criado_por_nome, v_origem_norm))
        WHERE id = v_plantao_anterior_id;

        UPDATE public.viatura_dispositivos_sessao
        SET ativo = false,
            desconectado_em = now()
        WHERE plantao_id = v_plantao_anterior_id AND ativo = true;
    END IF;

    v_pin := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

    INSERT INTO public.viatura_plantoes (
        instituicao_id,
        viatura_id,
        prefixo,
        status,
        pin_acesso,
        turno_label,
        tripulacao,
        criado_por_nome,
        origem,
        km_inicial
    )
    VALUES (
        v_vtr.instituicao_id,
        p_viatura_id,
        upper(v_vtr.prefixo),
        'ATIVO',
        v_pin,
        coalesce(p_turno_label, ''),
        coalesce(p_tripulacao, '{}'::jsonb),
        upper(coalesce(p_criado_por_nome, '')),
        v_origem_norm,
        nullif(v_km_limpo, '')
    )
    RETURNING id INTO v_novo_plantao_id;

    IF v_origem_norm = 'APP_CONDUTOR' THEN
        UPDATE public.viaturas
        SET app_logado = true,
            ultimo_ping_em = now(),
            atualizado_em = now()
        WHERE id = p_viatura_id;
    END IF;

    IF coalesce(p_device_uuid, '') <> '' THEN
        INSERT INTO public.viatura_dispositivos_sessao (
            instituicao_id,
            viatura_id,
            plantao_id,
            device_uuid,
            plataforma,
            push_token,
            papel_visual,
            integrante_nome,
            terminal_principal,
            ativo
        )
        VALUES (
            v_vtr.instituicao_id,
            p_viatura_id,
            v_novo_plantao_id,
            p_device_uuid,
            upper(coalesce(p_plataforma, 'ANDROID')),
            p_push_token,
            'CONDUTOR',
            upper(coalesce(p_tripulacao->>'condutor', p_criado_por_nome, '')),
            true,
            true
        )
        ON CONFLICT (plantao_id, device_uuid) DO UPDATE
        SET ativo = true,
            push_token = coalesce(excluded.push_token, public.viatura_dispositivos_sessao.push_token),
            desconectado_em = null;
    END IF;

    RETURN jsonb_build_object(
        'plantao_id', v_novo_plantao_id,
        'viatura_id', p_viatura_id,
        'prefixo', upper(v_vtr.prefixo),
        'pin_acesso', v_pin,
        'origem', v_origem_norm
    );
END;
$function$;

-- 3. Finalização de ocorrência: libera encerramento quando todos os ativos estão em QTA
CREATE OR REPLACE FUNCTION public.finalizar_ocorrencia_central(p_ocorrencia_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_ativos_sem_qta integer;
    v_qta_pendentes integer;
BEGIN
    SELECT COUNT(*) INTO v_ativos_sem_qta
    FROM public.ocorrencia_viaturas
    WHERE ocorrencia_id = p_ocorrencia_id
      AND upper(coalesce(status_empenho, '')) NOT IN ('FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'QTA', 'ENCERRADA')
      AND coalesce(em_qta_orfao, false) = false;

    IF v_ativos_sem_qta > 0 THEN
        RAISE EXCEPTION 'Bloqueado: ainda existe(m) % recurso(s) empenhado(s) ativo(s) nesta ocorrência sem QTA. Aguarde a finalização ou lance QTA antes de encerrar.', v_ativos_sem_qta;
    END IF;

    SELECT COUNT(*) INTO v_qta_pendentes
    FROM public.ocorrencia_viaturas
    WHERE ocorrencia_id = p_ocorrencia_id
      AND (coalesce(em_qta_orfao, false) = true OR upper(coalesce(status_empenho, '')) = 'QTA')
      AND upper(coalesce(status_empenho, '')) NOT IN ('FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA');

    UPDATE public.ocorrencias
    SET status_ocorrencia = 'FINALIZADA',
        encerrada_com_qta_pendente = (v_qta_pendentes > 0),
        atualizado_em = now()
    WHERE id = p_ocorrencia_id;

    RETURN jsonb_build_object(
        'ocorrencia_id', p_ocorrencia_id,
        'status_ocorrencia', 'FINALIZADA',
        'encerrada_com_qta_pendente', (v_qta_pendentes > 0),
        'qta_pendentes', v_qta_pendentes
    );
END;
$function$;

-- 4. Telemetria do app: grava silenciosamente em QTA pós-finalização e trava após último retorno
CREATE OR REPLACE FUNCTION public.atualizar_telemetria_empenho_viatura(
    p_empenho_id uuid,
    p_status_empenho text DEFAULT NULL::text,
    p_km_saida text DEFAULT NULL::text,
    p_km_chegada text DEFAULT NULL::text,
    p_h_acionamento text DEFAULT NULL::text,
    p_h_saida_base text DEFAULT NULL::text,
    p_h_chegada_qth text DEFAULT NULL::text,
    p_h_saida_qth text DEFAULT NULL::text,
    p_h_chegada_saude text DEFAULT NULL::text,
    p_h_saida_saude text DEFAULT NULL::text,
    p_h_encerramento text DEFAULT NULL::text,
    p_em_qta_orfao boolean DEFAULT NULL::boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_emp record;
    v_oc record;
    v_status text;
    v_status_limpo text;
    v_qta_flag boolean;
    v_qta_restantes integer;
    v_outro_empenho_ativo text;
BEGIN
    SELECT * INTO v_emp
    FROM public.ocorrencia_viaturas
    WHERE id = p_empenho_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'erro', 'Empenho não encontrado');
    END IF;

    SELECT * INTO v_oc
    FROM public.ocorrencias
    WHERE id = v_emp.ocorrencia_id
    FOR UPDATE;

    v_qta_flag := coalesce(p_em_qta_orfao, v_emp.em_qta_orfao, false)
                  OR upper(coalesce(p_status_empenho, '')) LIKE '%[QTA]%'
                  OR upper(coalesce(v_emp.status_empenho, '')) = 'QTA';

    IF upper(coalesce(v_oc.status_ocorrencia, '')) = 'FINALIZADA' THEN
        IF NOT coalesce(v_oc.encerrada_com_qta_pendente, false) OR NOT v_qta_flag THEN
            RETURN jsonb_build_object(
                'ok', false,
                'erro', 'Ocorrência já finalizada e bloqueada para novas escritas.'
            );
        END IF;
    END IF;

    v_status := coalesce(nullif(trim(p_status_empenho), ''), v_emp.status_empenho);
    v_status_limpo := upper(trim(regexp_replace(coalesce(v_status, ''), '\s*\[QTA\]\s*', '', 'gi')));

    IF v_status_limpo IN ('CONCLUIDA', 'FINALIZADA', 'ENCERRADA', 'CANCELADA') THEN
        v_qta_flag := false;
    END IF;

    UPDATE public.ocorrencia_viaturas
    SET
        status_empenho = v_status,
        em_qta_orfao = v_qta_flag,
        km_saida = CASE
            WHEN p_km_saida = '__CLEAR__' THEN ''
            WHEN p_km_saida IS NOT NULL AND trim(p_km_saida) <> '' THEN trim(p_km_saida)
            ELSE km_saida
        END,
        km_chegada = CASE
            WHEN p_km_chegada = '__CLEAR__' THEN ''
            WHEN p_km_chegada IS NOT NULL AND trim(p_km_chegada) <> '' THEN trim(p_km_chegada)
            ELSE km_chegada
        END,
        h_acionamento = CASE
            WHEN p_h_acionamento = '__CLEAR__' THEN ''
            WHEN p_h_acionamento ~ '^\d{2}:\d{2}$' THEN trim(p_h_acionamento)
            ELSE h_acionamento
        END,
        h_saida_base = CASE
            WHEN p_h_saida_base = '__CLEAR__' THEN ''
            WHEN p_h_saida_base ~ '^\d{2}:\d{2}$' THEN trim(p_h_saida_base)
            ELSE h_saida_base
        END,
        h_chegada_qth = CASE
            WHEN p_h_chegada_qth = '__CLEAR__' THEN ''
            WHEN p_h_chegada_qth ~ '^\d{2}:\d{2}$' THEN trim(p_h_chegada_qth)
            ELSE h_chegada_qth
        END,
        h_saida_qth = CASE
            WHEN p_h_saida_qth = '__CLEAR__' THEN ''
            WHEN p_h_saida_qth ~ '^\d{2}:\d{2}$' THEN trim(p_h_saida_qth)
            ELSE h_saida_qth
        END,
        h_chegada_saude = CASE
            WHEN p_h_chegada_saude = '__CLEAR__' THEN ''
            WHEN p_h_chegada_saude ~ '^\d{2}:\d{2}$' THEN trim(p_h_chegada_saude)
            ELSE h_chegada_saude
        END,
        h_saida_saude = CASE
            WHEN p_h_saida_saude = '__CLEAR__' THEN ''
            WHEN p_h_saida_saude ~ '^\d{2}:\d{2}$' THEN trim(p_h_saida_saude)
            ELSE h_saida_saude
        END,
        h_encerramento = CASE
            WHEN p_h_encerramento = '__CLEAR__' THEN ''
            WHEN p_h_encerramento ~ '^\d{2}:\d{2}$' THEN trim(p_h_encerramento)
            ELSE h_encerramento
        END,
        atualizado_em = now()
    WHERE id = p_empenho_id;

    -- Se a ocorrência já estava finalizada aguardando recursos em QTA e o último concluiu, trava escrita definitivamente
    IF upper(coalesce(v_oc.status_ocorrencia, '')) = 'FINALIZADA' AND coalesce(v_oc.encerrada_com_qta_pendente, false) THEN
        SELECT COUNT(*) INTO v_qta_restantes
        FROM public.ocorrencia_viaturas
        WHERE ocorrencia_id = v_emp.ocorrencia_id
          AND coalesce(em_qta_orfao, false) = true
          AND upper(coalesce(status_empenho, '')) NOT IN ('CONCLUIDA', 'FINALIZADA', 'ENCERRADA', 'CANCELADA');

        IF v_qta_restantes = 0 THEN
            UPDATE public.ocorrencias
            SET encerrada_com_qta_pendente = false,
                atualizado_em = now()
            WHERE id = v_emp.ocorrencia_id;
        END IF;
    END IF;

    -- Atualiza status único da viatura (evitando sobrescrever se já estiver em outro empenho mais recente)
    IF v_emp.viatura_id IS NOT NULL THEN
        SELECT status_empenho INTO v_outro_empenho_ativo
        FROM public.ocorrencia_viaturas
        WHERE viatura_id = v_emp.viatura_id
          AND id <> p_empenho_id
          AND upper(coalesce(status_empenho, '')) NOT IN ('CONCLUIDA', 'FINALIZADA', 'ENCERRADA', 'CANCELADA', 'QTA')
          AND coalesce(em_qta_orfao, false) = false
        ORDER BY criado_em DESC
        LIMIT 1;

        IF v_outro_empenho_ativo IS NULL THEN
            UPDATE public.viaturas
            SET status = CASE
                    WHEN v_status_limpo IN ('CONCLUIDA', 'FINALIZADA', 'ENCERRADA', 'CANCELADA') THEN 'DISPONIVEL'
                    WHEN v_qta_flag THEN v_status_limpo || ' [QTA]'
                    ELSE v_status_limpo
                END,
                app_logado = true,
                ultimo_ping_em = now(),
                atualizado_em = now()
            WHERE id = v_emp.viatura_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'empenho_id', p_empenho_id,
        'ocorrencia_id', v_emp.ocorrencia_id,
        'status_empenho', v_status,
        'em_qta_orfao', v_qta_flag
    );
END;
$function$;

-- 5. Marcos individuais: respeita trava pós-finalização e marcador silencioso de QTA
CREATE OR REPLACE FUNCTION public.registrar_marco_empenho(
    p_empenho_id uuid,
    p_campo text,
    p_valor_hhmm text DEFAULT NULL::text,
    p_origem_app boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_emp record;
    v_oc record;
    v_hora text;
    v_novo_status text;
    v_qta_flag boolean;
BEGIN
    SELECT * INTO v_emp FROM public.ocorrencia_viaturas WHERE id = p_empenho_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Empenho não encontrado.';
    END IF;

    SELECT * INTO v_oc FROM public.ocorrencias WHERE id = v_emp.ocorrencia_id FOR UPDATE;

    v_qta_flag := coalesce(v_emp.em_qta_orfao, false)
                  OR upper(coalesce(v_emp.status_empenho, '')) LIKE '%[QTA]%'
                  OR upper(coalesce(v_emp.status_empenho, '')) = 'QTA';

    IF upper(coalesce(v_oc.status_ocorrencia, '')) = 'FINALIZADA' THEN
        IF NOT coalesce(v_oc.encerrada_com_qta_pendente, false) OR NOT v_qta_flag THEN
            RAISE EXCEPTION 'Ocorrência já finalizada e bloqueada para novas escritas.';
        END IF;
    END IF;

    IF p_origem_app AND p_campo = 'h_acionamento' THEN
        RAISE EXCEPTION 'O horário de acionamento é registrado exclusivamente pela Central e não pode ser editado no aplicativo.';
    END IF;

    v_hora := coalesce(nullif(trim(p_valor_hhmm), ''), public.fn_hora_atual_hhmm());

    CASE p_campo
        WHEN 'h_aceite' THEN
            UPDATE public.ocorrencia_viaturas SET h_aceite = v_hora, status_empenho = CASE WHEN v_qta_flag THEN 'EMPENHADA [QTA]' ELSE 'EMPENHADA' END, atualizado_em = now() WHERE id = p_empenho_id;
        WHEN 'h_saida_base' THEN
            UPDATE public.ocorrencia_viaturas SET h_saida_base = v_hora, status_empenho = CASE WHEN v_qta_flag THEN 'QTI [QTA]' ELSE 'QTI' END, atualizado_em = now() WHERE id = p_empenho_id;
        WHEN 'h_chegada_qth' THEN
            UPDATE public.ocorrencia_viaturas SET h_chegada_qth = v_hora, status_empenho = CASE WHEN v_qta_flag THEN 'NO QTH [QTA]' ELSE 'NO QTH' END, atualizado_em = now() WHERE id = p_empenho_id;
        WHEN 'h_saida_qth' THEN
            UPDATE public.ocorrencia_viaturas SET h_saida_qth = v_hora, status_empenho = CASE WHEN v_qta_flag THEN 'QTI UNIDADE SAUDE [QTA]' ELSE 'QTI UNIDADE SAUDE' END, atualizado_em = now() WHERE id = p_empenho_id;
        WHEN 'h_chegada_saude' THEN
            UPDATE public.ocorrencia_viaturas SET h_chegada_saude = v_hora, status_empenho = CASE WHEN v_qta_flag THEN 'NA UNIDADE SAUDE [QTA]' ELSE 'NA UNIDADE SAUDE' END, atualizado_em = now() WHERE id = p_empenho_id;
        WHEN 'h_saida_saude' THEN
            UPDATE public.ocorrencia_viaturas SET h_saida_saude = v_hora, status_empenho = CASE WHEN v_qta_flag THEN 'QTI BASE QAP [QTA]' ELSE 'QTI BASE QAP' END, atualizado_em = now() WHERE id = p_empenho_id;
        ELSE
            RAISE EXCEPTION 'Campo de marco inválido: %', p_campo;
    END CASE;

    SELECT status_empenho INTO v_novo_status FROM public.ocorrencia_viaturas WHERE id = p_empenho_id;

    UPDATE public.viaturas
    SET status = v_novo_status,
        atualizado_em = now()
    WHERE id = v_emp.viatura_id;

    RETURN jsonb_build_object(
        'empenho_id', p_empenho_id,
        'campo', p_campo,
        'hora', v_hora,
        'status_empenho', v_novo_status
    );
END;
$function$;

-- 6. Busca acionamento ativo e informa QTA órfão ao app sem derrubar deslocamento em curso
CREATE OR REPLACE FUNCTION public.buscar_acionamento_ativo_viatura(
    p_viatura_id uuid,
    p_prefixo text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_vtr record;
  v_plantao record;
  v_empenho record;
  v_empenho_qta record;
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
   ORDER BY iniciado_em DESC NULLS LAST, id DESC
   LIMIT 1;

  -- Busca primeiro empenho ativo que NÃO esteja em QTA órfão
  SELECT *
    INTO v_empenho
    FROM public.ocorrencia_viaturas
   WHERE (
           viatura_id = v_vtr.id
           OR regexp_replace(upper(trim(coalesce(prefixo, ''))), '\s+', '', 'g') = v_prefixo_norm
         )
     AND upper(trim(coalesce(status_empenho, ''))) NOT IN ('QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA')
     AND coalesce(em_qta_orfao, false) = false
     AND upper(trim(coalesce(status_empenho, ''))) NOT LIKE '%[QTA]%'
   ORDER BY criado_em DESC, id DESC
   LIMIT 1;

  -- Verifica se há deslocamento órfão em QTA aguardando finalização do condutor
  SELECT *
    INTO v_empenho_qta
    FROM public.ocorrencia_viaturas
   WHERE (
           viatura_id = v_vtr.id
           OR regexp_replace(upper(trim(coalesce(prefixo, ''))), '\s+', '', 'g') = v_prefixo_norm
         )
     AND (coalesce(em_qta_orfao, false) = true OR upper(trim(coalesce(status_empenho, ''))) = 'QTA' OR upper(trim(coalesce(status_empenho, ''))) LIKE '%[QTA]%')
     AND upper(trim(coalesce(status_empenho, ''))) NOT IN ('FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA')
   ORDER BY atualizado_em DESC NULLS LAST, id DESC
   LIMIT 1;

  IF NOT FOUND OR v_empenho.id IS NULL THEN
    RETURN jsonb_build_object(
      'ativo', false,
      'viatura_id', v_vtr.id,
      'prefixo', upper(trim(v_vtr.prefixo)),
      'plantao_id', coalesce(v_plantao.id::text, ''),
      'pin_acesso', coalesce(v_plantao.pin_acesso, ''),
      'qta_retorno_base', (v_empenho_qta.id IS NOT NULL),
      'qta_ocorrencia_id', coalesce(v_empenho_qta.ocorrencia_id::text, '')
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
    'qta_retorno_base', (v_empenho_qta.id IS NOT NULL),
    'qta_ocorrencia_id', coalesce(v_empenho_qta.ocorrencia_id::text, ''),
    'empenho_anterior_id', coalesce(v_empenho_qta.id::text, ''),
    'ocorrencia_anterior_id', coalesce(v_empenho_qta.ocorrencia_id::text, ''),
    'km_referencia_anterior', coalesce(v_empenho_qta.km_chegada, v_empenho_qta.km_saida, ''),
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
$function$;
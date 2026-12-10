import { ShieldAlert } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { registrarAuditoria, registrarAlteracoesEmLote } from '../lib/auditoria'
import {
    CORES_START,
    CORES_VAZIAS,
    normalizarCoresVtr,
    somarCoresVtr,
    inferirStatusPorHorario,
    calcularBalancoVitimas,
} from './painelCentralHelpers'

const STATUS_EMPENHO_LIBERADOS_FINALIZACAO = new Set([
    'FINALIZADA',
    'ENCERRADA',
    'CONCLUIDA',
    'QTA',
])

const STATUS_FROTA_BAIXADA = new Set([
    'BAIXADA',
    'BAIXADO',
    'INATIVA',
    'INDISPONIVEL_BAIXA',
])

const STATUS_PERMITIDOS_REMANEJAMENTO = new Set([
    'ACIONADA',
    'EMPENHADA',
    'QTI',
    'QTI BASE QAP',
    'DISPONIVEL',
])

const STATUS_BLOQUEADOS_QTA_LIXEIRA = new Set([
    'NA UNIDADE SAUDE',
    'CHEGADA SAUDE',
    'RETORNANDO BASE',
    'QTI BASE QAP',
    'CONCLUIDA',
    'FINALIZADA',
    'ENCERRADA',
])

const empenhosEmOperacao = new Set()
const remanejamentosEmOperacao = new Set()

function normalizarStatusEmpenhoLimpo(statusRaw) {
    return String(statusRaw || '')
        .replace(/\[QTA\]/gi, '')
        .trim()
        .toUpperCase()
}

function montarCamposRegulacaoPreenchidosParaEmpenho(oc) {
    if (!oc || typeof oc !== 'object') return {}

    const updates = {}
    const setSePreenchido = (chave, valor) => {
        if (valor === undefined || valor === null) return
        if (typeof valor === 'string') {
            const limpo = valor.trim()
            if (limpo !== '' && !(oc[chave] && String(oc[chave]).trim() !== '')) {
                updates[chave] = limpo
            }
            return
        }
        if (typeof valor === 'boolean') {
            if (valor && !oc[chave]) {
                updates[chave] = true
            }
        }
    }

    setSePreenchido('quadro_clinico', oc.quadro_clinico)
    setSePreenchido('conduta_regulacao', oc.conduta_regulacao)
    setSePreenchido('prioridade', oc.prioridade ? String(oc.prioridade).toUpperCase() : '')
    setSePreenchido('protocolo_imv', Boolean(oc.protocolo_imv))
    setSePreenchido('apoio_policia', Boolean(oc.apoio_policia))
    setSePreenchido('apoio_cobom_resgate', Boolean(oc.apoio_cobom_resgate))
    setSePreenchido('destino_instituicao', oc.destino_instituicao ? String(oc.destino_instituicao).toUpperCase() : '')
    setSePreenchido('destino_uf', oc.destino_uf ? String(oc.destino_uf).toUpperCase() : '')
    setSePreenchido('destino_cidade', oc.destino_cidade ? String(oc.destino_cidade).toUpperCase() : '')

    if (Array.isArray(oc.pacientes_cena) && oc.pacientes_cena.length > 0 && !Array.isArray(oc.pacientes_cena_salvos)) {
        updates.pacientes_cena = oc.pacientes_cena
    }

    return updates
}

function construirDirecionamentoVtr(
    solicitacaoContexto,
    ocorrenciaSelecionada,
    normalizarRecursosSolicitados,
    motivoReempenho = ''
) {
    const reqFonte =
        solicitacaoContexto ||
        (Array.isArray(normalizarRecursosSolicitados?.(ocorrenciaSelecionada?.recursos_solicitados)) &&
            normalizarRecursosSolicitados(ocorrenciaSelecionada.recursos_solicitados).length === 1
            ? normalizarRecursosSolicitados(ocorrenciaSelecionada.recursos_solicitados)[0]
            : null)

    const textoReempenhoLimpo = String(motivoReempenho || '').trim().toUpperCase()
    const ehReempenho = Boolean(textoReempenhoLimpo)

    const baseDirecionamento = !reqFonte
        ? {
            recurso_solicitado: (ocorrenciaSelecionada?.recurso_indicado || '').trim().toUpperCase(),
            paciente_id: '',
            paciente_nome: '',
            sem_paciente_especifico: true,
            observacao: '',
        }
        : (() => {
            const nomePac = (reqFonte.paciente_info?.nome || reqFonte.paciente_nome || '').trim().toUpperCase()
            const temPacienteEspecifico = Boolean(nomePac || reqFonte.paciente_id)

            return {
                recurso_solicitado: (reqFonte.recurso || '').trim().toUpperCase(),
                paciente_id: reqFonte.paciente_id || '',
                paciente_nome: temPacienteEspecifico ? (nomePac || 'PACIENTE NÃO IDENTIFICADO') : '',
                sem_paciente_especifico: !temPacienteEspecifico,
                observacao: (reqFonte.observacao || '').trim().toUpperCase(),
            }
        })()

    if (!ehReempenho) {
        return baseDirecionamento
    }

    return {
        ...baseDirecionamento,
        reempenho: true,
        motivo_reempenho: textoReempenhoLimpo,
        reempenho_em: new Date().toISOString(),
    }
}

export async function executarEmpenharViatura({
    perfil,
    podeEditarRadio,
    ocorrenciaSelecionada,
    empenhosDaOcorrencia,
    todosEmpenhos = [],
    ocorrencias = [],
    viaturas,
    viaturaParaEmpenhar,
    setViaturaParaEmpenhar,
    setEditRadio,
    setEditRegulador,
    setOcorrencias,
    setSalvandoSecao,
    setMensagemModal,
    horaAtualHhMm,
    normalizarRecursosSolicitados,
    carregarTudo,
    prefixoOverride = null,
    solicitacaoContexto = null,
    motivoReempenho = '',
    onEmpenhoConcluido = null,
}) {
    const prefixoAlvo = (prefixoOverride || viaturaParaEmpenhar || '').trim().toUpperCase()
    if (!podeEditarRadio || !ocorrenciaSelecionada || !prefixoAlvo) return null

    const chaveLock = `EMP_${ocorrenciaSelecionada.id}_${prefixoAlvo}`
    if (empenhosEmOperacao.has(chaveLock)) return null

    const instituicaoOcId = ocorrenciaSelecionada?.instituicao_id || null
    const viaturasElegiveis = instituicaoOcId
        ? viaturas.filter((v) => !v.instituicao_id || v.instituicao_id === instituicaoOcId)
        : viaturas

    const vtrObj =
        viaturasElegiveis.find((v) => v.prefixo.toUpperCase() === prefixoAlvo) ||
        viaturas.find((v) => v.prefixo.toUpperCase() === prefixoAlvo)

    if (!vtrObj) return null

    if (instituicaoOcId && vtrObj.instituicao_id && vtrObj.instituicao_id !== instituicaoOcId) {
        setMensagemModal(`A viatura ${vtrObj.prefixo} pertence a outra instituição e não está disponível para esta ocorrência.`)
        return null
    }

    const jaVinculadaAtiva = empenhosDaOcorrencia.some(
        (e) =>
            (e.viatura_id === vtrObj.id ||
                (e.prefixo || '').trim().toUpperCase() === vtrObj.prefixo.toUpperCase()) &&
            !['QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA'].includes(
                normalizarStatusEmpenhoLimpo(e.status_empenho)
            )
    )
    if (jaVinculadaAtiva) {
        setMensagemModal(`A viatura ${vtrObj.prefixo} já está empenhada nesta ocorrência.`)
        return null
    }

    const baseEmpenhosBusca = Array.isArray(todosEmpenhos) && todosEmpenhos.length > 0
        ? todosEmpenhos
        : empenhosDaOcorrencia

    const empenhoAnteriorOutraOc = [...baseEmpenhosBusca]
        .reverse()
        .find(
            (e) =>
                e.ocorrencia_id !== ocorrenciaSelecionada.id &&
                (e.viatura_id === vtrObj.id ||
                    (e.prefixo || '').trim().toUpperCase() === vtrObj.prefixo.toUpperCase()) &&
                !['QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA'].includes(
                    normalizarStatusEmpenhoLimpo(e.status_empenho)
                )
        ) || null

    const ocAnteriorObj = empenhoAnteriorOutraOc
        ? (ocorrencias || []).find((o) => o.id === empenhoAnteriorOutraOc.ocorrencia_id) || null
        : null

    const registroQtaAnterior = [...empenhosDaOcorrencia]
        .reverse()
        .find(
            (e) =>
                (e.viatura_id === vtrObj.id ||
                    (e.prefixo || '').trim().toUpperCase() === vtrObj.prefixo.toUpperCase()) &&
                ['QTA', 'CANCELADA'].includes(normalizarStatusEmpenhoLimpo(e.status_empenho))
        )

    empenhosEmOperacao.add(chaveLock)
    setSalvandoSecao(true)
    setMensagemModal('')
    const horaAcion = horaAtualHhMm()
    const textoReempenhoLimpo = String(motivoReempenho || '').trim().toUpperCase()

    const direcionamentoObj = construirDirecionamentoVtr(
        solicitacaoContexto,
        ocorrenciaSelecionada,
        normalizarRecursosSolicitados,
        textoReempenhoLimpo
    )

    try {
        const baseFields = {
            instituicao_id: instituicaoOcId || vtrObj.instituicao_id || null,
            ocorrencia_id: ocorrenciaSelecionada.id,
            viatura_id: vtrObj.id,
            prefixo: vtrObj.prefixo.toUpperCase(),
            status_empenho: 'ACIONADA',
            em_qta_orfao: false,
            vitimas_cores: CORES_VAZIAS,
            pacientes_detalhes: [],
            km_saida: vtrObj.km_atual || '',
            km_chegada: '',
            h_acionamento: horaAcion,
            h_encerramento: '',
            aceito_condutor: false,
            lido_por: [],
            empenhado_por: perfil?.id || null,
            empenhado_por_nome: (perfil?.nome_completo || '').toUpperCase(),
            atualizado_em: new Date().toISOString(),
        }

        let empCriado = null
        let error = null

        if (registroQtaAnterior?.id) {
            const respUpdate = await supabase
                .from('ocorrencia_viaturas')
                .update({
                    ...baseFields,
                    direcionamento_solicitacao: direcionamentoObj,
                })
                .eq('id', registroQtaAnterior.id)
                .select()
                .single()

            empCriado = respUpdate.data
            error = respUpdate.error

            if (error && /direcionamento_solicitacao|aceito_condutor|lido_por/i.test(error.message || '')) {
                const retryUpd = await supabase
                    .from('ocorrencia_viaturas')
                    .update({
                        instituicao_id: baseFields.instituicao_id,
                        ocorrencia_id: baseFields.ocorrencia_id,
                        viatura_id: baseFields.viatura_id,
                        prefixo: baseFields.prefixo,
                        status_empenho: 'ACIONADA',
                        em_qta_orfao: false,
                        vitimas_cores: CORES_VAZIAS,
                        pacientes_detalhes: [],
                        km_saida: baseFields.km_saida,
                        km_chegada: '',
                        h_acionamento: horaAcion,
                        h_encerramento: '',
                        empenhado_por: baseFields.empenhado_por,
                        empenhado_por_nome: baseFields.empenhado_por_nome,
                        atualizado_em: baseFields.atualizado_em,
                    })
                    .eq('id', registroQtaAnterior.id)
                    .select()
                    .single()
                empCriado = retryUpd.data
                error = retryUpd.error
            }
        } else {
            const respInsert = await supabase
                .from('ocorrencia_viaturas')
                .insert({
                    ...baseFields,
                    direcionamento_solicitacao: direcionamentoObj,
                })
                .select()
                .single()

            empCriado = respInsert.data
            error = respInsert.error

            if (error && /direcionamento_solicitacao|aceito_condutor|lido_por/i.test(error.message || '')) {
                const retryInsert = await supabase
                    .from('ocorrencia_viaturas')
                    .insert({
                        instituicao_id: baseFields.instituicao_id,
                        ocorrencia_id: baseFields.ocorrencia_id,
                        viatura_id: baseFields.viatura_id,
                        prefixo: baseFields.prefixo,
                        status_empenho: 'ACIONADA',
                        em_qta_orfao: false,
                        vitimas_cores: CORES_VAZIAS,
                        pacientes_detalhes: [],
                        km_saida: baseFields.km_saida,
                        km_chegada: '',
                        h_acionamento: horaAcion,
                        empenhado_por: baseFields.empenhado_por,
                        empenhado_por_nome: baseFields.empenhado_por_nome,
                    })
                    .select()
                    .single()
                empCriado = retryInsert.data
                error = retryInsert.error
            }
        }

        if (error) {
            setMensagemModal(`Erro ao empenhar viatura: ${error.message}`)
            return null
        }

        await supabase.from('viaturas').update({ status: 'ACIONADA' }).eq('id', vtrObj.id)

        const novoStatusOc =
            ocorrenciaSelecionada.status_ocorrencia === 'PENDENTE'
                ? 'DESPACHADA'
                : ocorrenciaSelecionada.status_ocorrencia

        const extrasRegulacao = montarCamposRegulacaoPreenchidosParaEmpenho(ocorrenciaSelecionada)

        const updatesOc = {
            ...extrasRegulacao,
            status_ocorrencia: novoStatusOc,
            h_acionamento: ocorrenciaSelecionada.h_acionamento || horaAcion,
            atualizado_em: new Date().toISOString(),
        }

        const reqsAtuais = normalizarRecursosSolicitados(ocorrenciaSelecionada.recursos_solicitados)
        let atualizouSolicitacoes = false
        let proximaListaReqs = reqsAtuais

        if (solicitacaoContexto && reqsAtuais.length > 0) {
            const tipoVtr = (vtrObj.tipo || '').trim().toUpperCase()
            const tipoSolicitado = (solicitacaoContexto.recurso || '').trim().toUpperCase()
            const mesmoTipoSolicitado = Boolean(tipoSolicitado) && tipoVtr === tipoSolicitado

            const montada = []
            for (const req of reqsAtuais) {
                const matchId = solicitacaoContexto.id && req.id === solicitacaoContexto.id
                const matchFallback =
                    !solicitacaoContexto.id &&
                    !req.atendido &&
                    (req.recurso || '').toUpperCase() === tipoSolicitado &&
                    (req.paciente_id || '') === (solicitacaoContexto.paciente_id || '')

                if (matchId || matchFallback) {
                    atualizouSolicitacoes = true
                    if (mesmoTipoSolicitado) {
                        const qtdAtual = Math.max(1, parseInt(req.quantidade, 10) || 1)
                        if (qtdAtual > 1) {
                            montada.push({
                                ...req,
                                quantidade: qtdAtual - 1,
                            })
                        }
                    } else {
                        const vinculosAnteriores = Array.isArray(req.recursos_empenhados_vinculados)
                            ? req.recursos_empenhados_vinculados
                            : []
                        montada.push({
                            ...req,
                            atendido: false,
                            recursos_empenhados_vinculados: [
                                ...vinculosAnteriores,
                                {
                                    empenho_id: empCriado?.id || '',
                                    prefixo: vtrObj.prefixo.toUpperCase(),
                                    tipo: tipoVtr,
                                    empenhado_em: new Date().toISOString(),
                                },
                            ],
                        })
                    }
                } else {
                    montada.push(req)
                }
            }

            if (atualizouSolicitacoes) {
                proximaListaReqs = montada
                updatesOc.recursos_solicitados = proximaListaReqs
            }
        }

        await supabase
            .from('ocorrencias')
            .update(updatesOc)
            .eq('id', ocorrenciaSelecionada.id)

        setEditRadio((prev) => (prev ? { ...prev, status_ocorrencia: novoStatusOc } : prev))
        if (atualizouSolicitacoes) {
            setEditRegulador?.((prev) =>
                prev ? { ...prev, recursos_solicitados: proximaListaReqs } : prev
            )
            setOcorrencias?.((prev) =>
                prev.map((o) =>
                    o.id === ocorrenciaSelecionada.id
                        ? { ...o, status_ocorrencia: novoStatusOc, recursos_solicitados: proximaListaReqs }
                        : o
                )
            )
        }

        let falhouAuditoria = false
        const resAudEmp = await registrarAuditoria({
            perfil,
            tabela: 'ocorrencia_viaturas',
            registroId: empCriado?.id || ocorrenciaSelecionada.id,
            acao: 'CRIACAO',
            campo: textoReempenhoLimpo ? 'REEMPENHO_VTR' : 'EMPENHO_VTR',
            valorNovo: textoReempenhoLimpo
                ? `VTR ${vtrObj.prefixo.toUpperCase()} reempenhada na ocorrência ${ocorrenciaSelecionada.numero_ocorrencia} • MOTIVO: ${textoReempenhoLimpo}`
                : `VTR ${vtrObj.prefixo.toUpperCase()} empenhada na ocorrência ${ocorrenciaSelecionada.numero_ocorrencia}`,
        })
        if (!resAudEmp.ok) falhouAuditoria = true

        if (solicitacaoContexto) {
            const detalheSolic = [
                `SOLICITADO: ${solicitacaoContexto.quantidade || 1}x ${(solicitacaoContexto.recurso || 'RECURSO').toUpperCase()}`,
                `ENVIADO: ${vtrObj.prefixo.toUpperCase()} (${(vtrObj.tipo || '').toUpperCase() || 'VTR'})`,
                direcionamentoObj.sem_paciente_especifico
                    ? 'PACIENTE: SEM PACIENTE ESPECÍFICO'
                    : `PACIENTE: ${direcionamentoObj.paciente_nome}`,
                direcionamentoObj.observacao
                    ? `OBS: ${direcionamentoObj.observacao}`
                    : '',
                textoReempenhoLimpo
                    ? `REEMPENHO: ${textoReempenhoLimpo}`
                    : '',
            ]
                .filter(Boolean)
                .join(' • ')

            const resAudDir = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: empCriado?.id || ocorrenciaSelecionada.id,
                acao: 'EDICAO',
                campo: `DIRECIONAMENTO_REGULADOR_${vtrObj.prefixo.toUpperCase()}`,
                valorNovo: detalheSolic,
            })
            if (!resAudDir.ok) falhouAuditoria = true
        } else if (reqsAtuais.length > 0 || textoReempenhoLimpo) {
            const resumoReqs = [
                ...reqsAtuais.map(
                    (r) =>
                        `${r.quantidade}x ${r.recurso}${r.paciente_nome ? ` [PAC: ${r.paciente_nome}]` : ' [SEM PACIENTE ESPECÍFICO]'}${r.observacao ? ` (${r.observacao})` : ''}`
                ),
                textoReempenhoLimpo ? `REEMPENHO: ${textoReempenhoLimpo}` : '',
            ]
                .filter(Boolean)
                .join(' | ')
            const resAudReqs = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: empCriado?.id || ocorrenciaSelecionada.id,
                acao: 'EDICAO',
                campo: `DIRECIONAMENTO_REGULADOR_${vtrObj.prefixo.toUpperCase()}`,
                valorNovo: resumoReqs,
            })
            if (!resAudReqs.ok) falhouAuditoria = true
        }

        setViaturaParaEmpenhar('')
        setMensagemModal(
            falhouAuditoria
                ? `Viatura ${vtrObj.prefixo.toUpperCase()} empenhada, mas houve falha na gravação da auditoria.`
                : textoReempenhoLimpo
                    ? `Viatura ${vtrObj.prefixo.toUpperCase()} reempenhada com mensagem.`
                    : `Viatura ${vtrObj.prefixo.toUpperCase()} empenhada.`
        )
        await carregarTudo({ silencioso: true })

        const infoAnterior = empenhoAnteriorOutraOc
            ? {
                empenhoAnteriorId: empenhoAnteriorOutraOc.id,
                ocorrenciaId: empenhoAnteriorOutraOc.ocorrencia_id,
                numeroOcorrencia: ocAnteriorObj?.numero_ocorrencia || '',
                prefixoVtr: vtrObj.prefixo.toUpperCase(),
                instituicaoId: ocAnteriorObj?.instituicao_id || instituicaoOcId || null,
            }
            : null

        onEmpenhoConcluido?.({
            empCriado,
            vtrObj,
            ocorrenciaAnterior: infoAnterior,
        })

        return infoAnterior
    } finally {
        empenhosEmOperacao.delete(chaveLock)
        setSalvandoSecao(false)
    }
}

export async function executarAtualizarStatusEmpenho({
    perfil,
    podeEditarRadio,
    ocorrenciaSelecionada,
    emp,
    novoStatusEmpenho,
    obterDraftVtr,
    atualizarDraftVtr,
    setEditRadio,
    setSalvandoSecao,
    setMensagemModal,
    horaAtualHhMm,
    carregarTudo,
}) {
    if (!podeEditarRadio || !emp?.id) return
    const lockId = `ST_${emp.id}`
    if (empenhosEmOperacao.has(lockId)) return

    empenhosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    try {
        const horaAgora = horaAtualHhMm()
        const draftAtual = obterDraftVtr(emp)
        const updatesEmp = {
            status_empenho: novoStatusEmpenho,
            atualizado_em: new Date().toISOString(),
        }

        if (novoStatusEmpenho === 'NO QTH' && !draftAtual.h_chegada_qth) {
            updatesEmp.h_chegada_qth = horaAgora
        } else if (novoStatusEmpenho === 'QTI UNIDADE SAUDE' && !draftAtual.h_saida_qth) {
            updatesEmp.h_saida_qth = horaAgora
        } else if (novoStatusEmpenho === 'NA UNIDADE SAUDE' && !draftAtual.h_chegada_saude) {
            updatesEmp.h_chegada_saude = horaAgora
        } else if (
            (novoStatusEmpenho === 'QTI BASE QAP' || novoStatusEmpenho === 'QTA') &&
            !draftAtual.h_encerramento
        ) {
            updatesEmp.h_encerramento = horaAgora
        }

        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update(updatesEmp)
            .eq('id', emp.id)

        if (!error) {
            atualizarDraftVtr(emp.id, emp, updatesEmp)

            const statusFrota =
                novoStatusEmpenho === 'QTI BASE QAP' || novoStatusEmpenho === 'QTA'
                    ? 'DISPONIVEL'
                    : novoStatusEmpenho

            await supabase.from('viaturas').update({ status: statusFrota }).eq('id', emp.viatura_id)

            if (ocorrenciaSelecionada) {
                const proximoStatusOc =
                    novoStatusEmpenho === 'NO QTH' ||
                        novoStatusEmpenho === 'QTI UNIDADE SAUDE' ||
                        novoStatusEmpenho === 'NA UNIDADE SAUDE'
                        ? 'EM_ANDAMENTO'
                        : ocorrenciaSelecionada.status_ocorrencia

                const updatesOc = {
                    status_ocorrencia: proximoStatusOc,
                    atualizado_em: new Date().toISOString(),
                }
                if (novoStatusEmpenho === 'NO QTH' && !ocorrenciaSelecionada.h_chegada_qth) {
                    updatesOc.h_chegada_qth = horaAgora
                }
                if (novoStatusEmpenho === 'NA UNIDADE SAUDE' && !ocorrenciaSelecionada.h_chegada_saude) {
                    updatesOc.h_chegada_saude = horaAgora
                }

                await supabase.from('ocorrencias').update(updatesOc).eq('id', ocorrenciaSelecionada.id)
                setEditRadio((prev) => (prev ? { ...prev, status_ocorrencia: proximoStatusOc } : prev))
            }

            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: emp.id,
                acao: 'EDICAO',
                campo: 'STATUS_EMPENHO_VTR',
                valorAnterior: emp.status_empenho,
                valorNovo: `${emp.prefixo} -> ${novoStatusEmpenho}`,
            })

            setMensagemModal(
                !resAud.ok
                    ? `Status da ${emp.prefixo} atualizado para ${novoStatusEmpenho}, mas falhou na auditoria.`
                    : `Status da ${emp.prefixo} atualizado para ${novoStatusEmpenho}.`
            )
            await carregarTudo({ silencioso: true })
        }
    } finally {
        empenhosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export function executarAlterarHorarioEStatusVtr({
    emp,
    chaveHorario,
    novoValor,
    obterDraftVtr,
    atualizarDraftVtr,
}) {
    const draftAtual = obterDraftVtr(emp)
    const proximoStatus = inferirStatusPorHorario(
        chaveHorario,
        novoValor,
        draftAtual.status_empenho
    )
    atualizarDraftVtr(emp.id, emp, {
        [chaveHorario]: novoValor,
        status_empenho: proximoStatus,
    })
}

export async function executarSalvarHorariosVtr({
    perfil,
    podeEditarRadio,
    emp,
    obterDraftVtr,
    setSalvandoSecao,
    setMensagemModal,
    carregarTudo,
}) {
    if (!podeEditarRadio || !emp?.id) return
    const lockId = `HR_${emp.id}`
    if (empenhosEmOperacao.has(lockId)) return

    const draft = obterDraftVtr(emp)
    empenhosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    try {
        const statusParaSalvar = draft.status_empenho || emp.status_empenho || 'ACIONADA'

        const payloadVtr = {
            status_empenho: statusParaSalvar,
            km_saida: (draft.km_saida || '').trim(),
            km_chegada: (draft.km_chegada || '').trim(),
            h_acionamento: (draft.h_acionamento || '').trim(),
            h_saida_base: (draft.h_saida_base || '').trim(),
            h_chegada_qth: (draft.h_chegada_qth || '').trim(),
            h_saida_qth: (draft.h_saida_qth || '').trim(),
            h_chegada_saude: (draft.h_chegada_saude || '').trim(),
            h_saida_saude: (draft.h_saida_saude || '').trim(),
            h_encerramento: (draft.h_encerramento || '').trim(),
            atualizado_em: new Date().toISOString(),
        }

        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update(payloadVtr)
            .eq('id', emp.id)

        if (error) {
            setMensagemModal(`Erro ao salvar horários da ${emp.prefixo}: ${error.message}`)
        } else {
            const statusFrota =
                normalizarStatusEmpenhoLimpo(statusParaSalvar) === 'QTI BASE QAP' ||
                normalizarStatusEmpenhoLimpo(statusParaSalvar) === 'QTA'
                    ? 'DISPONIVEL'
                    : statusParaSalvar
            await supabase.from('viaturas').update({ status: statusFrota }).eq('id', emp.viatura_id)

            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: emp.id,
                acao: 'EDICAO',
                campo: `TEMPOS_VTR_${emp.prefixo}`,
                valorNovo: `STATUS:${statusParaSalvar} | ACION:${payloadVtr.h_acionamento || '--:--'} | SAÍDA:${payloadVtr.h_saida_base || '--:--'} | QTH:${payloadVtr.h_chegada_qth || '--:--'} | SAÚDE:${payloadVtr.h_chegada_saude || '--:--'} | ENC:${payloadVtr.h_encerramento || '--:--'}`,
            })
            setMensagemModal(
                !resAud.ok
                    ? `Horários da viatura ${emp.prefixo} salvos, mas houve falha na auditoria.`
                    : `Horários e status (${statusParaSalvar}) da viatura ${emp.prefixo} salvos.`
            )
            await carregarTudo({ silencioso: true })
        }
    } finally {
        empenhosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export async function executarDesvincularEmpenho({
    perfil,
    podeEditarRadio,
    ocorrenciaSelecionada = null,
    emp,
    setEditRegulador = null,
    setOcorrencias = null,
    setSalvandoSecao,
    setMensagemModal,
    horaAtualHhMm = null,
    normalizarRecursosSolicitados = null,
    carregarTudo,
}) {
    if (!podeEditarRadio || !emp?.id) return
    const lockId = `QTA_${emp.id}`
    if (empenhosEmOperacao.has(lockId)) return

    const statusAtualEmp = normalizarStatusEmpenhoLimpo(emp.status_empenho)
    if (STATUS_BLOQUEADOS_QTA_LIXEIRA.has(statusAtualEmp)) {
        setMensagemModal?.(
            `QTA bloqueado pela lixeira para ${emp.prefixo} (${statusAtualEmp}): após chegada na unidade de saúde, o QTA exige chamado e aviso via rádio.`
        )
        return
    }

    empenhosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    const horaQta =
        typeof horaAtualHhMm === 'function'
            ? horaAtualHhMm()
            : new Date().toTimeString().slice(0, 5)

    const aceitouEmpenho = Boolean(emp.aceito_condutor)
    const kmInicialLimpo = String(emp.km_saida || '').trim()
    const kmFinalAtualLimpo = String(emp.km_chegada || '').trim()
    const kmFinalResolvido = !aceitouEmpenho
        ? (kmFinalAtualLimpo || kmInicialLimpo)
        : kmFinalAtualLimpo

    try {
        const updatesEmpQta = !aceitouEmpenho
            ? {
                status_empenho: 'FINALIZADA',
                em_qta_orfao: false,
                h_encerramento: emp.h_encerramento || horaQta,
                km_chegada: kmFinalResolvido,
                atualizado_em: new Date().toISOString(),
            }
            : {
                status_empenho: 'QTA',
                em_qta_orfao: false,
                h_encerramento: emp.h_encerramento || horaQta,
                km_chegada: kmFinalResolvido,
                atualizado_em: new Date().toISOString(),
            }

        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update(updatesEmpQta)
            .eq('id', emp.id)

        if (!error) {
            if (emp.viatura_id) {
                const updatesVtrQta = { status: 'DISPONIVEL' }
                if (!aceitouEmpenho && kmFinalResolvido) {
                    updatesVtrQta.km_atual = kmFinalResolvido
                }
                await supabase.from('viaturas').update(updatesVtrQta).eq('id', emp.viatura_id)
            }

            if (ocorrenciaSelecionada && typeof normalizarRecursosSolicitados === 'function') {
                const prefixoEmpUpper = String(emp.prefixo || '').trim().toUpperCase()
                const listaAtual = normalizarRecursosSolicitados(ocorrenciaSelecionada.recursos_solicitados)
                let proximaLista = listaAtual.map((req) => {
                    const vinculos = Array.isArray(req.recursos_empenhados_vinculados)
                        ? req.recursos_empenhados_vinculados
                        : []
                    const vinculosFiltrados = vinculos.filter((v) => v.empenho_id !== emp.id)
                    const viaturasVinc = Array.isArray(req.viaturas_vinculadas)
                        ? req.viaturas_vinculadas.filter(
                            (p) => String(p || '').trim().toUpperCase() !== prefixoEmpUpper
                        )
                        : []

                    if (
                        vinculosFiltrados.length !== vinculos.length ||
                        viaturasVinc.length !== (req.viaturas_vinculadas || []).length
                    ) {
                        return {
                            ...req,
                            atendido: !aceitouEmpenho && vinculosFiltrados.length === 0 ? false : req.atendido,
                            viaturas_vinculadas: viaturasVinc,
                            recursos_empenhados_vinculados: vinculosFiltrados,
                        }
                    }
                    return req
                })

                const snap = emp?.direcionamento_solicitacao?.solicitacao_atendida_snapshot
                if (snap && snap.recurso) {
                    const recUpper = String(snap.recurso).trim().toUpperCase()
                    const pacIdSnap = snap.paciente_id || ''
                    const pacNomeSnap = String(snap.paciente_nome || '').trim().toUpperCase()

                    const idxExistente = proximaLista.findIndex(
                        (r) =>
                            !r.atendido &&
                            (r.recurso || '').toUpperCase() === recUpper &&
                            (r.paciente_id || '') === pacIdSnap &&
                            (r.paciente_nome || '').toUpperCase() === pacNomeSnap
                    )

                    if (idxExistente >= 0) {
                        proximaLista = proximaLista.map((r, i) =>
                            i === idxExistente
                                ? { ...r, quantidade: (parseInt(r.quantidade, 10) || 1) + 1 }
                                : r
                        )
                    } else {
                        proximaLista = [
                            ...proximaLista,
                            {
                                id: snap.id || `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                recurso: recUpper,
                                quantidade: 1,
                                paciente_id: pacIdSnap,
                                paciente_nome: pacNomeSnap,
                                paciente_info: snap.paciente_info || null,
                                observacao: String(snap.observacao || '').toUpperCase(),
                                atendido: false,
                                viaturas_vinculadas: [],
                                recursos_empenhados_vinculados: [],
                            },
                        ]
                    }
                }

                await supabase
                    .from('ocorrencias')
                    .update({
                        recursos_solicitados: proximaLista,
                        atualizado_em: new Date().toISOString(),
                    })
                    .eq('id', ocorrenciaSelecionada.id)

                setEditRegulador?.((prev) =>
                    prev ? { ...prev, recursos_solicitados: proximaLista } : prev
                )
                setOcorrencias?.((prev) =>
                    prev.map((o) =>
                        o.id === ocorrenciaSelecionada.id
                            ? { ...o, recursos_solicitados: proximaLista }
                            : o
                    )
                )
            }

            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: emp.id,
                acao: 'EDICAO',
                campo: 'EMPENHO_VTR_QTA',
                valorAnterior: `${emp.prefixo} (${emp.status_empenho})`,
                valorNovo: `${emp.prefixo} -> ${updatesEmpQta.status_empenho}${!aceitouEmpenho && kmFinalResolvido ? ` (KM FINAL ${kmFinalResolvido})` : ''}`,
            })

            setMensagemModal(
                !resAud.ok
                    ? `QTA enviado para ${emp.prefixo}, mas houve falha na gravação da auditoria.`
                    : !aceitouEmpenho
                        ? `QTA antes do aceite registrado para ${emp.prefixo}: status FINALIZADA, viatura DISPONIVEL (ENC ${updatesEmpQta.h_encerramento}${kmFinalResolvido ? ` • KM FINAL ${kmFinalResolvido}` : ''}).`
                        : `Comando de QTA enviado para ${emp.prefixo} e solicitação restaurada quando aplicável.`
            )
            await carregarTudo({ silencioso: true })
        }
    } finally {
        empenhosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export async function executarSolicitarRemanejamento({
    perfil,
    podeEditarRadio,
    empOrigem,
    ocorrenciaDestino,
    solicitacaoDestino = null,
    motivoCentral = '',
    setSalvandoSecao,
    setMensagemModal,
    carregarTudo,
}) {
    if (!podeEditarRadio || !empOrigem?.id || !ocorrenciaDestino?.id) return
    const lockId = `REM_SOL_${empOrigem.id}`
    if (remanejamentosEmOperacao.has(lockId)) return

    const statusUpper = normalizarStatusEmpenhoLimpo(empOrigem.status_empenho)

    if (!STATUS_PERMITIDOS_REMANEJAMENTO.has(statusUpper)) {
        setMensagemModal(
            `Remanejamento bloqueado: a viatura ${empOrigem.prefixo} está em ${statusUpper} (permitido apenas antes de chegar ao QTH ou após sair da unidade de saúde).`
        )
        return
    }

    remanejamentosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    try {
        const direcionamentoDestino = {
            recurso_solicitado: String(solicitacaoDestino?.recurso || ocorrenciaDestino?.recurso_indicado || '')
                .trim()
                .toUpperCase(),
            paciente_id: solicitacaoDestino?.paciente_id || '',
            paciente_nome: String(solicitacaoDestino?.paciente_info?.nome || solicitacaoDestino?.paciente_nome || '')
                .trim()
                .toUpperCase(),
            sem_paciente_especifico: !(solicitacaoDestino?.paciente_info?.nome || solicitacaoDestino?.paciente_nome || solicitacaoDestino?.paciente_id),
            observacao: String(solicitacaoDestino?.observacao || '').trim().toUpperCase(),
        }

        const { data, error } = await supabase.rpc('solicitar_remanejamento_viatura', {
            p_empenho_origem_id: empOrigem.id,
            p_ocorrencia_destino_id: ocorrenciaDestino.id,
            p_solicitacao_destino_id: solicitacaoDestino?.id || null,
            p_direcionamento_destino: direcionamentoDestino,
            p_motivo_central: motivoCentral || `REALOCAÇÃO PARA OCORRÊNCIA #${ocorrenciaDestino.numero_ocorrencia || ''}`,
            p_solicitado_por_id: perfil?.id || null,
            p_solicitado_por_nome: perfil?.nome_completo || '',
        })

        if (error) {
            setMensagemModal(`Erro ao solicitar remanejamento: ${error.message}`)
            return
        }

        const resAud = await registrarAuditoria({
            perfil,
            tabela: 'viatura_remanejamentos',
            registroId: data?.remanejamento_id || empOrigem.id,
            acao: 'CRIACAO',
            campo: 'SOLICITACAO_REMANEJAMENTO',
            valorNovo: `VTR ${empOrigem.prefixo}: Ocorrência ${empOrigem.ocorrencia_id} -> #${ocorrenciaDestino.numero_ocorrencia || ocorrenciaDestino.id}`,
        })

        setMensagemModal(
            !resAud.ok
                ? `Remanejamento da ${empOrigem.prefixo} solicitado, mas falhou na auditoria.`
                : `Solicitação de remanejamento da ${empOrigem.prefixo} enviada para aceite do condutor (#${ocorrenciaDestino.numero_ocorrencia || ocorrenciaDestino.id}).`
        )
        await carregarTudo({ silencioso: true })
    } finally {
        remanejamentosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export async function executarCancelarRemanejamento({
    perfil,
    podeEditarRadio,
    remanejamentoId,
    prefixo = '',
    setSalvandoSecao,
    setMensagemModal,
    carregarTudo,
}) {
    if (!podeEditarRadio || !remanejamentoId) return
    const lockId = `REM_CANC_${remanejamentoId}`
    if (remanejamentosEmOperacao.has(lockId)) return

    remanejamentosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    try {
        const { error } = await supabase.rpc('cancelar_remanejamento_viatura', {
            p_remanejamento_id: remanejamentoId,
            p_cancelado_por_nome: perfil?.nome_completo || 'CENTRAL',
        })

        if (error) {
            setMensagemModal(`Erro ao cancelar remanejamento: ${error.message}`)
            return
        }

        const resAud = await registrarAuditoria({
            perfil,
            tabela: 'viatura_remanejamentos',
            registroId: remanejamentoId,
            acao: 'EDICAO',
            campo: 'CANCELAMENTO_REMANEJAMENTO',
            valorNovo: `Remanejamento ${prefixo ? `da ${prefixo} ` : ''}cancelado pela central; estado anterior restaurado.`,
        })

        setMensagemModal(
            !resAud.ok
                ? 'Remanejamento cancelado pela central, mas falhou na gravação da auditoria.'
                : 'Remanejamento cancelado pela central. Estado anterior restaurado no aplicativo e na fila.'
        )
        await carregarTudo({ silencioso: true })
    } finally {
        remanejamentosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export async function executarSalvarRadio({
    perfil,
    podeEditarRadio,
    ocorrenciaSelecionada,
    empenhosDaOcorrencia,
    viaturas = [],
    editRadio,
    statusForcado = null,
    setEditRadio,
    setSalvandoSecao,
    setMensagemModal,
    horaAtualHhMm,
    carregarTudo,
}) {
    if (!podeEditarRadio || !ocorrenciaSelecionada?.id || !editRadio) return
    const lockId = `RADIO_${ocorrenciaSelecionada.id}`
    if (empenhosEmOperacao.has(lockId)) return

    empenhosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    try {
        const statusFinal = statusForcado || editRadio.status_ocorrencia || 'PENDENTE'

        if (statusFinal === 'FINALIZADA') {
            const bloqueios = (empenhosDaOcorrencia || []).filter((emp) => {
                const stEmp = normalizarStatusEmpenhoLimpo(emp.status_empenho)
                if (STATUS_EMPENHO_LIBERADOS_FINALIZACAO.has(stEmp)) return false

                const vtrFro = Array.isArray(viaturas)
                    ? viaturas.find(
                        (v) =>
                            (emp.viatura_id && v.id === emp.viatura_id) ||
                            (emp.prefixo && String(v.prefixo || '').trim().toUpperCase() === String(emp.prefixo || '').trim().toUpperCase())
                    )
                    : null
                const stFro = normalizarStatusEmpenhoLimpo(vtrFro?.status)
                if (STATUS_FROTA_BAIXADA.has(stFro)) return false

                return true
            })

            if (bloqueios.length > 0) {
                const listaBloqueios = bloqueios
                    .map((emp) => `${emp.prefixo} (${String(emp.status_empenho || 'EMPENHADA').trim().toUpperCase()})`)
                    .join(', ')
                setMensagemModal(
                    `Não é possível finalizar a ocorrência: existem viaturas ainda empenhadas fora de FINALIZADA/ENCERRADA/BAIXADA: ${listaBloqueios}.`
                )
                return
            }
        }

        const payload = {
            status_ocorrencia: statusFinal,
            codigo_j: (editRadio.codigo_j || '').trim().toUpperCase(),
            codigo_qta: (editRadio.codigo_qta || '').trim().toUpperCase(),
            observacao_radio: (editRadio.observacao_radio || '').trim(),
            atualizado_em: new Date().toISOString(),
        }

        const { error } = await supabase
            .from('ocorrencias')
            .update(payload)
            .eq('id', ocorrenciaSelecionada.id)

        if (error) {
            setMensagemModal(`Erro ao salvar despacho do Rádio: ${error.message}`)
        } else {
            if (statusFinal === 'FINALIZADA' || statusFinal === 'CANCELADA') {
                const horaEnc = horaAtualHhMm()
                for (const emp of empenhosDaOcorrencia) {
                    const stEmpLimpo = normalizarStatusEmpenhoLimpo(emp.status_empenho)
                    if (
                        stEmpLimpo !== 'QTI BASE QAP' &&
                        stEmpLimpo !== 'QTA' &&
                        stEmpLimpo !== 'CONCLUIDA' &&
                        stEmpLimpo !== 'FINALIZADA'
                    ) {
                        const aceitouEmp = Boolean(emp.aceito_condutor)
                        const kmInicialEmp = String(emp.km_saida || '').trim()
                        const kmFinalEmp = String(emp.km_chegada || '').trim()
                        const kmFinalParaGravar =
                            statusFinal === 'CANCELADA' && !aceitouEmp
                                ? (kmFinalEmp || kmInicialEmp)
                                : emp.km_chegada

                        await supabase
                            .from('ocorrencia_viaturas')
                            .update({
                                status_empenho: statusFinal === 'CANCELADA' ? 'QTA' : 'CONCLUIDA',
                                em_qta_orfao: false,
                                h_encerramento: emp.h_encerramento || horaEnc,
                                km_chegada: kmFinalParaGravar,
                                atualizado_em: new Date().toISOString(),
                            })
                            .eq('id', emp.id)

                        const updatesVtrEnc = { status: 'DISPONIVEL' }
                        if (statusFinal === 'CANCELADA' && !aceitouEmp && kmFinalParaGravar) {
                            updatesVtrEnc.km_atual = kmFinalParaGravar
                        }
                        await supabase.from('viaturas').update(updatesVtrEnc).eq('id', emp.viatura_id)
                    }
                }
            }

            const resAud = await registrarAlteracoesEmLote({
                perfil,
                tabela: 'ocorrencias',
                registroId: ocorrenciaSelecionada.id,
                anterior: ocorrenciaSelecionada,
                novo: payload,
                campos: ['status_ocorrencia', 'codigo_j', 'codigo_qta', 'observacao_radio'],
            })

            setEditRadio((prev) => (prev ? { ...prev, status_ocorrencia: statusFinal } : prev))
            setMensagemModal(
                !resAud.ok
                    ? `Registro do Rádio Operador salvo (${statusFinal}), mas houve falha na auditoria.`
                    : `Registro do Rádio Operador salvo (${statusFinal}).`
            )
            await carregarTudo({ silencioso: true })
        }
    } finally {
        empenhosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export async function executarAlterarCorVtr({
    perfil,
    podeEditarRadio,
    podeEditarRegulador,
    emp,
    corId,
    delta,
    setSalvandoSecao,
    setMensagemModal,
    carregarTudo,
}) {
    if ((!podeEditarRadio && !podeEditarRegulador) || !emp?.id) return
    const lockId = `COR_${emp.id}_${corId}`
    if (empenhosEmOperacao.has(lockId)) return

    const atual = normalizarCoresVtr(emp.vitimas_cores)
    const proximoValor = Math.max(0, (atual[corId] || 0) + delta)
    const novasCores = { ...atual, [corId]: proximoValor }

    empenhosEmOperacao.add(lockId)
    setSalvandoSecao(true)
    setMensagemModal('')

    try {
        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update({
                vitimas_cores: novasCores,
                atualizado_em: new Date().toISOString(),
            })
            .eq('id', emp.id)

        if (!error) {
            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: emp.id,
                acao: 'EDICAO',
                campo: `VITIMAS_${corId}_${emp.prefixo}`,
                valorAnterior: String(atual[corId] || 0),
                valorNovo: String(proximoValor),
            })
            if (!resAud.ok) {
                setMensagemModal(`Vítimas atualizadas na ${emp.prefixo}, mas falhou na auditoria.`)
            }
            await carregarTudo({ silencioso: true })
        } else {
            setMensagemModal(`Erro ao atualizar vítimas na ${emp.prefixo}: ${error.message}`)
        }
    } finally {
        empenhosEmOperacao.delete(lockId)
        setSalvandoSecao(false)
    }
}

export function renderizarPainelBalancoVitimas(
    oc,
    empenhosDaOc,
    { permitirEditarVtr = false, salvandoSecao = false, onAlterarCorVtr } = {}
) {
    const balanco = calcularBalancoVitimas(oc, empenhosDaOc)
    const isMultiplas = balanco.totalEstimado >= 2
    const empenhosAtivosBalanco = (empenhosDaOc || []).filter(
        (emp) => normalizarStatusEmpenhoLimpo(emp.status_empenho) !== 'QTA'
    )

    if (!isMultiplas && !oc.protocolo_imv && balanco.embarcadasVtr === 0) {
        return null
    }

    return (
        <div
            className={`rounded-xl p-3 space-y-2.5 border ${oc.protocolo_imv
                ? 'bg-red-950/35 border-qth-red'
                : 'bg-amber-950/25 border-qth-yellow/60'
                }`}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase flex items-center gap-1.5 text-white">
                    <ShieldAlert
                        className={`w-4 h-4 ${oc.protocolo_imv ? 'text-red-400' : 'text-qth-yellow'}`}
                    />
                    {oc.protocolo_imv
                        ? 'PROTOCOLO IMV ATIVO — CONTROLE DE VÍTIMAS E EMBARQUE START'
                        : `MÚLTIPLAS VÍTIMAS (${balanco.totalEstimado} ESTIMADAS) — BALANÇO OPERACIONAL`}
                </span>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold uppercase">
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-white border border-slate-600">
                        ESTIMADAS: {balanco.totalEstimado}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-qth-blue/30 text-blue-200 border border-blue-500/50">
                        EM VTRs: {balanco.embarcadasVtr}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-purple-900/40 text-purple-200 border border-purple-500/40">
                        EXT / 3ºs: {balanco.meiosProprios + balanco.terceiros + balanco.obitoLocal}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-qth-orange/25 text-orange-200 border border-qth-orange/50">
                        PENDENTES CENA: {balanco.saldoPendente}
                    </span>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
                {CORES_START.map((cor) => (
                    <span
                        key={cor.id}
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded border uppercase ${cor.chip}`}
                    >
                        {cor.label}: {balanco.totaisCor[cor.id] || 0}
                    </span>
                ))}
                {balanco.meiosProprios > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-600 uppercase">
                        MEIOS PRÓPRIOS: {balanco.meiosProprios}
                    </span>
                )}
                {balanco.terceiros > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-600 uppercase">
                        TERCEIROS: {balanco.terceiros}
                    </span>
                )}
                {balanco.obitoLocal > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-600 uppercase">
                        ÓBITO LOCAL: {balanco.obitoLocal}
                    </span>
                )}
            </div>

            {empenhosAtivosBalanco.length > 0 && (
                <div className="space-y-2 pt-1">
                    {empenhosAtivosBalanco.map((emp) => {
                        const coresEmp = normalizarCoresVtr(emp.vitimas_cores)
                        const totalEmp = somarCoresVtr(coresEmp)
                        return (
                            <div
                                key={emp.id}
                                className="bg-qth-card/90 border border-slate-700 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2"
                            >
                                <div>
                                    <span className="text-xs font-extrabold text-white uppercase">
                                        {emp.prefixo}
                                    </span>{' '}
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">
                                        ({emp.status_empenho}) • {totalEmp} EMBARCADA(S)
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    {CORES_START.map((cor) => (
                                        <div
                                            key={cor.id}
                                            className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-extrabold ${cor.chip}`}
                                        >
                                            <span>{cor.label}:</span>
                                            <span>{coresEmp[cor.id] || 0}</span>
                                            {permitirEditarVtr && (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={salvandoSecao || (coresEmp[cor.id] || 0) <= 0}
                                                        onClick={() => onAlterarCorVtr?.(emp, cor.id, -1)}
                                                        className="ml-1 px-1.5 py-0.5 rounded bg-black/40 hover:bg-black/70 disabled:opacity-30 cursor-pointer"
                                                    >
                                                        -
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={salvandoSecao}
                                                        onClick={() => onAlterarCorVtr?.(emp, cor.id, 1)}
                                                        className="px-1.5 py-0.5 rounded bg-black/40 hover:bg-black/70 disabled:opacity-30 cursor-pointer"
                                                    >
                                                        +
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
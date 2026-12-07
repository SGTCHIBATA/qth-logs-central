import { useState, useMemo } from 'react'
import {
    AlertTriangle,
    Truck,
    CheckCircle2,
    Lock,
    Clock,
    Save,
    Trash2,
    Layers,
    Share2,
    X,
    MapPin,
} from 'lucide-react'
import SelectPesquisavel from './SelectPesquisavel'
import {
    CORES_START,
    STATUS_OCORRENCIA_OPCOES,
    CODIGOS_J,
    CODIGOS_QTA,
    STATUS_EMPENHO_VTR,
    normalizarCoresVtr,
    formatarEnderecoOcorrencia,
    construirUrlRota,
    obterGrupoDisponibilidadeVtr,
    obterEstiloRecursoMiniPainel,
    extrairCoordsOcorrenciaSegura,
    ordenarRecursosRecomendados,
} from '../utils/painelCentralHelpers'

const STATUS_SEM_LIXEIRA_APOS_SAUDE = new Set([
    'NA UNIDADE SAUDE',
    'CHEGADA SAUDE',
    'RETORNANDO BASE',
    'QTI BASE QAP',
    'CONCLUIDA',
    'FINALIZADA',
    'ENCERRADA',
])

const STATUS_ENCERRADOS_EMP = new Set([
    'CONCLUIDA',
    'FINALIZADA',
    'ENCERRADA',
    'CANCELADA',
])

const OPCOES_STATUS_VTR_SEM_QTA = (STATUS_EMPENHO_VTR || []).filter(
    (s) => String(s || '').trim().toUpperCase() !== 'QTA'
)

const JANELA_PING_ONLINE_MS = 90_000

function isVtrComApp(vtr) {
    if (!vtr) return true
    if (vtr.possui_app === false) return false
    const tipo = String(vtr.tipo || '').trim().toUpperCase()
    if (tipo === 'EXTERNO' || tipo === 'APOIO EXTERNO') return false
    return true
}

function isVtrOnlineApp(vtr) {
    if (!isVtrComApp(vtr)) return false
    if (!vtr?.app_logado) return false
    if (!vtr?.ultimo_ping_em) return true
    const ts = new Date(vtr.ultimo_ping_em).getTime()
    if (Number.isNaN(ts)) return true
    return Date.now() - ts <= JANELA_PING_ONLINE_MS
}

function isEmpenhoEmQta(emp) {
    if (!emp) return false
    const st = String(emp.status_empenho || '').trim().toUpperCase()
    return Boolean(emp.em_qta_orfao) || st === 'QTA' || st.includes('[QTA]')
}

export default function AbaRadioOperador({
    ocorrenciaSelecionada,
    empenhosDaOcorrencia,
    todosEmpenhos = [],
    ocorrencias = [],
    viaturas,
    bases = [],
    mapaInstituicoes = {},
    editRadio,
    setEditRadio,
    viaturaParaEmpenhar,
    setViaturaParaEmpenhar,
    podeEditarRadio,
    ocorrenciaFinalizada = false,
    salvandoSecao,
    recursosOrdenadosMiniPainel,
    normalizarRecursosSolicitados,
    renderPainelBalancoVitimas,
    obterDraftVtr,
    handleEmpenharViatura,
    handleAtualizarStatusEmpenho,
    handleDesvincularEmpenho,
    handleAlterarCorVtr,
    handleSalvarRadio,
    handleRemoverSolicitacaoDespacho,
    setMensagemModal,
}) {
    const podeEditar = Boolean(podeEditarRadio) && !ocorrenciaFinalizada
    const [solicitacaoPreparando, setSolicitacaoPreparando] = useState(null)

    const naturezaOc = (ocorrenciaSelecionada?.tipo_atendimento || 'PRIMÁRIO').toUpperCase()
    const isTransferencia = naturezaOc !== 'PRIMÁRIO'
    const enderecoOc = formatarEnderecoOcorrencia(ocorrenciaSelecionada)
    const urlRotaOc = ocorrenciaFinalizada ? '' : construirUrlRota(ocorrenciaSelecionada)

    const coordsOcorrencia = useMemo(
        () => extrairCoordsOcorrenciaSegura(ocorrenciaSelecionada),
        [ocorrenciaSelecionada]
    )

    const basesLookup = useMemo(() => {
        const mapa = new Map()
        for (const b of bases || []) {
            if (b?.id) mapa.set(b.id, b)
        }
        return mapa
    }, [bases])

    const mapaOcorrenciasPorId = useMemo(() => {
        const mapa = new Map()
        for (const oc of ocorrencias || []) {
            if (oc?.id) mapa.set(oc.id, oc)
        }
        if (ocorrenciaSelecionada?.id) {
            mapa.set(ocorrenciaSelecionada.id, ocorrenciaSelecionada)
        }
        return mapa
    }, [ocorrencias, ocorrenciaSelecionada])

    const mapaVtrsPorId = useMemo(() => {
        const mapaId = new Map()
        const mapaPref = new Map()
        for (const v of viaturas || []) {
            if (v?.id) mapaId.set(v.id, v)
            if (v?.prefixo) mapaPref.set(String(v.prefixo).trim().toUpperCase(), v)
        }
        return { mapaId, mapaPref }
    }, [viaturas])

    const vinculoAtivoPorViatura = useMemo(() => {
        const fonte = Array.isArray(todosEmpenhos) && todosEmpenhos.length > 0
            ? todosEmpenhos
            : (empenhosDaOcorrencia || [])
        const mapa = new Map()

        for (const emp of fonte) {
            const stUpper = String(emp?.status_empenho || '').trim().toUpperCase()
            if (STATUS_ENCERRADOS_EMP.has(stUpper)) continue

            const ocVinculada = mapaOcorrenciasPorId.get(emp.ocorrencia_id)
            const numOc = String(ocVinculada?.numero_ocorrencia || '').trim().toUpperCase()
            const emQta = isEmpenhoEmQta(emp)

            const chaveVtr = emp.viatura_id || String(emp.prefixo || '').trim().toUpperCase()
            if (!chaveVtr) continue

            const anterior = mapa.get(chaveVtr)
            if (!anterior || (!anterior.emQta && emQta)) {
                mapa.set(chaveVtr, {
                    empenho: emp,
                    numeroOcorrencia: numOc ? `OC #${numOc}` : 'OC S/N',
                    emQta,
                })
            }
        }
        return mapa
    }, [todosEmpenhos, empenhosDaOcorrencia, mapaOcorrenciasPorId])

    function obterEtiquetaOrigemRecurso(vtr) {
        if (!vtr) return 'EXT'
        if (!isVtrComApp(vtr)) return 'EXT'
        const sigla = String(mapaInstituicoes[vtr.instituicao_id] || '').trim().toUpperCase()
        return sigla || 'EXT'
    }

    function obterResumoEstadoRecurso(vtr, empVinculado = null) {
        const vinculo =
            vinculoAtivoPorViatura.get(vtr?.id) ||
            vinculoAtivoPorViatura.get(String(vtr?.prefixo || empVinculado?.prefixo || '').trim().toUpperCase()) ||
            null

        const empAtivo = empVinculado || vinculo?.empenho || null
        const draftEmp =
            empAtivo && typeof obterDraftVtr === 'function'
                ? obterDraftVtr(empAtivo)
                : null

        const stBruto = String(
            draftEmp?.status_empenho || empAtivo?.status_empenho || vtr?.status || 'DISPONIVEL'
        )
            .trim()
            .toUpperCase()

        const comApp = isVtrComApp(vtr)
        const onlineApp = isVtrOnlineApp(vtr)
        const ocVinculada = empAtivo?.ocorrencia_id
            ? mapaOcorrenciasPorId.get(empAtivo.ocorrencia_id)
            : null
        const numOcEmp = String(ocVinculada?.numero_ocorrencia || '').trim().toUpperCase()
        const ocTag = numOcEmp ? `OC #${numOcEmp}` : (vinculo?.numeroOcorrencia || '')
        const emQta = empAtivo ? isEmpenhoEmQta(empAtivo) : Boolean(vinculo?.emQta)
        const statusBaseLimpo = stBruto.replace(/\s*\[QTA\]\s*/gi, '').trim()

        const emAtendimento =
            Boolean(empAtivo) &&
            !STATUS_ENCERRADOS_EMP.has(statusBaseLimpo) &&
            statusBaseLimpo !== 'QTA'

        if (emAtendimento) {
            const sufixoQta = emQta ? ' [QTA]' : ''
            const statusUnico = `${statusBaseLimpo}${sufixoQta}`
            return {
                statusTexto: ocTag ? `${statusUnico} • ${ocTag}` : statusUnico,
                statusCurto: statusUnico,
                ocTag,
                isOfflineApp: false,
                isOnlineLivre: false,
            }
        }

        if (!comApp) {
            const label = 'DISPONÍVEL'
            return {
                statusTexto: ocTag ? `${label} • ${ocTag}` : label,
                statusCurto: label,
                ocTag,
                isOfflineApp: false,
                isOnlineLivre: true,
            }
        }

        if (!onlineApp) {
            return {
                statusTexto: ocTag ? `OFFLINE • ${ocTag}` : 'OFFLINE',
                statusCurto: 'OFFLINE',
                ocTag,
                isOfflineApp: true,
                isOnlineLivre: false,
            }
        }

        return {
            statusTexto: ocTag ? `ONLINE / DISPONÍVEL • ${ocTag}` : 'ONLINE / DISPONÍVEL',
            statusCurto: 'ONLINE / DISPONÍVEL',
            ocTag,
            isOfflineApp: false,
            isOnlineLivre: true,
        }
    }

    const origemOc = [
        ocorrenciaSelecionada?.origem_instituicao,
        ocorrenciaSelecionada?.origem_rua
            ? `${ocorrenciaSelecionada.origem_rua}${ocorrenciaSelecionada?.origem_numero ? `, ${ocorrenciaSelecionada.origem_numero}` : ''}`
            : '',
        ocorrenciaSelecionada?.origem_bairro,
        ocorrenciaSelecionada?.origem_cidade || ocorrenciaSelecionada?.origem_uf
            ? `${ocorrenciaSelecionada?.origem_cidade || ''} - ${ocorrenciaSelecionada?.origem_uf || 'PR'}`
            : '',
    ]
        .filter(Boolean)
        .join(' • ')

    const destinoOc = [
        ocorrenciaSelecionada?.destino_instituicao,
        ocorrenciaSelecionada?.destino_cidade || ocorrenciaSelecionada?.destino_uf
            ? `${ocorrenciaSelecionada?.destino_cidade || ''} - ${ocorrenciaSelecionada?.destino_uf || 'PR'}`
            : '',
    ]
        .filter(Boolean)
        .join(' • ')

    // Mantém empenhos em QTA vinculados até o condutor concluir o retorno/finalização
    const empenhosAtivos = useMemo(() => {
        return (empenhosDaOcorrencia || []).filter((emp) => {
            const stUpper = String(emp.status_empenho || '').trim().toUpperCase()
            return !STATUS_ENCERRADOS_EMP.has(stUpper)
        })
    }, [empenhosDaOcorrencia])

    // Exibe todos os empenhos vinculados (ativos primeiro e encerrados em seguida em modo leitura)
    const empenhosVisiveisCards = useMemo(() => {
        const lista = [...(empenhosDaOcorrencia || [])]
        return lista.sort((a, b) => {
            const stA = String(a?.status_empenho || '').trim().toUpperCase().replace(/\s*\[QTA\]\s*/gi, '').trim()
            const stB = String(b?.status_empenho || '').trim().toUpperCase().replace(/\s*\[QTA\]\s*/gi, '').trim()
            const encA = STATUS_ENCERRADOS_EMP.has(stA) ? 1 : 0
            const encB = STATUS_ENCERRADOS_EMP.has(stB) ? 1 : 0
            return encA - encB
        })
    }, [empenhosDaOcorrencia])

    const podeFinalizarOcorrencia = useMemo(() => {
        return podeEditar && !empenhosAtivos.some((emp) => !isEmpenhoEmQta(emp))
    }, [podeEditar, empenhosAtivos])

    const solicitacoesPendentes = useMemo(() => {
        const todas = normalizarRecursosSolicitados(ocorrenciaSelecionada?.recursos_solicitados)
        return todas.filter((r) => !r.atendido)
    }, [ocorrenciaSelecionada?.recursos_solicitados, normalizarRecursosSolicitados])

    const recomendacaoPainelLateral = useMemo(() => {
        const baseLista = Array.isArray(recursosOrdenadosMiniPainel)
            ? recursosOrdenadosMiniPainel
            : (viaturas || []).map((v) => {
                const prefixoUpper = (v.prefixo || '').toUpperCase().trim()
                const statusUpper = (v.status || 'DISPONIVEL').toUpperCase().trim()
                return {
                    ...v,
                    prefixoUpper,
                    statusUpper,
                    grupo: obterGrupoDisponibilidadeVtr(statusUpper),
                    meta: obterEstiloRecursoMiniPainel(statusUpper),
                }
            })

        return ordenarRecursosRecomendados({
            recursos: baseLista,
            ocorrencia: ocorrenciaSelecionada,
            basesLookup,
            obterGrupoStatus: obterGrupoDisponibilidadeVtr,
        })
    }, [recursosOrdenadosMiniPainel, viaturas, ocorrenciaSelecionada, basesLookup])

    const recursosOrdenadosPopup = useMemo(() => {
        if (!solicitacaoPreparando || !podeEditar) return []
        const tipoSolicitado = (solicitacaoPreparando.recurso || '').trim().toUpperCase()
        const temCoordsOc = Boolean(coordsOcorrencia)

        const preparados = (viaturas || []).map((v) => {
            const prefixoUpper = (v.prefixo || '').trim().toUpperCase()
            const tipoUpper = (v.tipo || '').trim().toUpperCase()
            const vinculo =
                vinculoAtivoPorViatura.get(v?.id) ||
                vinculoAtivoPorViatura.get(prefixoUpper) ||
                null
            const empAtivo = vinculo?.empenho || null
            const statusUpper = String(
                empAtivo?.status_empenho || v.status || 'DISPONIVEL'
            )
                .trim()
                .toUpperCase()
            const baseLotacao = (v.base_cidade || v.cidade || 'BASE NÃO INFORMADA').trim().toUpperCase()
            const grupoDisp = obterGrupoDisponibilidadeVtr(statusUpper)
            const mesmoTipo = Boolean(tipoSolicitado) && tipoUpper === tipoSolicitado
            const origemTag = obterEtiquetaOrigemRecurso(v)
            const estadoResumo = obterResumoEstadoRecurso(v, empAtivo)

            let faixaPrioridade = 4
            if (mesmoTipo && grupoDisp === 0) faixaPrioridade = 0
            else if (mesmoTipo && grupoDisp === 1) faixaPrioridade = 1
            else if (!mesmoTipo && grupoDisp === 0) faixaPrioridade = 2
            else if (!mesmoTipo && grupoDisp === 1) faixaPrioridade = 3

            return {
                ...v,
                prefixoUpper,
                tipoUpper: tipoUpper || 'RECURSO',
                statusUpper,
                baseLotacao,
                origemTag,
                estadoResumo,
                mesmoTipo,
                grupo: grupoDisp,
                faixaPrioridade,
                meta: obterEstiloRecursoMiniPainel(statusUpper),
            }
        })

        const ordenadosPorProxEStatus = ordenarRecursosRecomendados({
            recursos: preparados,
            ocorrencia: ocorrenciaSelecionada,
            basesLookup,
            obterGrupoStatus: obterGrupoDisponibilidadeVtr,
        }).recursos

        return ordenadosPorProxEStatus.sort((a, b) => {
            if (temCoordsOc) {
                const aTemDist = typeof a.distanciaKm === 'number' && Number.isFinite(a.distanciaKm)
                const bTemDist = typeof b.distanciaKm === 'number' && Number.isFinite(b.distanciaKm)
                if (aTemDist && bTemDist && a.distanciaKm !== b.distanciaKm) {
                    return a.distanciaKm - b.distanciaKm
                }
                if (aTemDist && !bTemDist) return -1
                if (!aTemDist && bTemDist) return 1
            }

            if (a.faixaPrioridade !== b.faixaPrioridade) {
                return a.faixaPrioridade - b.faixaPrioridade
            }
            return a.prefixoUpper.localeCompare(b.prefixoUpper, 'pt-BR')
        })
    }, [
        solicitacaoPreparando,
        podeEditar,
        viaturas,
        coordsOcorrencia,
        ocorrenciaSelecionada,
        basesLookup,
        mapaInstituicoes,
        vinculoAtivoPorViatura,
        mapaOcorrenciasPorId,
        obterDraftVtr,
    ])

    function obterInfoDirecionamentoCard(emp) {
        const dir = emp?.direcionamento_solicitacao
        if (dir && typeof dir === 'object') {
            const semPac = Boolean(dir.sem_paciente_especifico) || !String(dir.paciente_nome || '').trim()
            return {
                pacienteLabel: semPac
                    ? 'SEM PACIENTE ESPECÍFICO'
                    : String(dir.paciente_nome || '').trim().toUpperCase(),
                semPacienteEspecifico: semPac,
                observacaoLabel: String(dir.observacao || '').trim().toUpperCase(),
                recursoSolicitadoLabel: String(dir.recurso_solicitado || '').trim().toUpperCase(),
            }
        }

        const todasReqs = normalizarRecursosSolicitados(ocorrenciaSelecionada?.recursos_solicitados)
        const reqVinculado = todasReqs.find(
            (r) =>
                Array.isArray(r.recursos_empenhados_vinculados) &&
                r.recursos_empenhados_vinculados.some(
                    (v) => v.empenho_id === emp.id || (v.prefixo || '').toUpperCase() === (emp.prefixo || '').toUpperCase()
                )
        )

        if (reqVinculado) {
            const nomePac = String(reqVinculado.paciente_info?.nome || reqVinculado.paciente_nome || '').trim().toUpperCase()
            const semPac = !nomePac && !reqVinculado.paciente_id
            return {
                pacienteLabel: semPac ? 'SEM PACIENTE ESPECÍFICO' : (nomePac || 'PACIENTE NÃO IDENTIFICADO'),
                semPacienteEspecifico: semPac,
                observacaoLabel: String(reqVinculado.observacao || '').trim().toUpperCase(),
                recursoSolicitadoLabel: String(reqVinculado.recurso || '').trim().toUpperCase(),
            }
        }

        return {
            pacienteLabel: 'SEM PACIENTE ESPECÍFICO',
            semPacienteEspecifico: true,
            observacaoLabel: '',
            recursoSolicitadoLabel: '',
        }
    }

    function montarTextoWhatsApp() {
        const reqs = normalizarRecursosSolicitados(ocorrenciaSelecionada?.recursos_solicitados)
        const resumoReqs =
            reqs.length > 0
                ? reqs
                    .map(
                        (r) =>
                            `${r.quantidade}x ${r.recurso || 'RECURSO'}${r.paciente_nome ? ` (PAC: ${r.paciente_nome})` : ''}`
                    )
                    .join(' | ')
                : ocorrenciaSelecionada?.recurso_indicado || 'A DEFINIR'

        const linhas = [
            `*QTH LOGS — DESPACHO / APOIO*`,
            `*OCORRÊNCIA:* #${ocorrenciaSelecionada?.numero_ocorrencia || 'S/N'}`,
            `*PRIORIDADE:* ${ocorrenciaSelecionada?.prioridade || 'MÉDIA'}${ocorrenciaSelecionada?.protocolo_imv ? ' • *IMV ATIVO*' : ''}`,
            `*NATUREZA:* ${naturezaOc}`,
            `*MOTIVO:* ${ocorrenciaSelecionada?.motivo || 'NÃO INFORMADO'}`,
            `*VÍTIMAS:* ${ocorrenciaSelecionada?.numero_vitimas || 1}`,
        ]

        const apoiosAtivos = [
            ocorrenciaSelecionada?.apoio_policia ? 'POLÍCIA' : '',
            ocorrenciaSelecionada?.apoio_cobom_resgate ? 'COBOM / RESGATE' : '',
        ].filter(Boolean)

        if (apoiosAtivos.length > 0) {
            linhas.push(`*APOIO SOLICITADO:* ${apoiosAtivos.join(' + ')}`)
        }

        if (isTransferencia) {
            if (origemOc) linhas.push(`*ORIGEM:* ${origemOc}`)
            if (destinoOc) linhas.push(`*DESTINO:* ${destinoOc}`)
        } else {
            linhas.push(`*ENDEREÇO:* ${enderecoOc}`)
        }

        if (ocorrenciaSelecionada?.coordenadas) {
            linhas.push(`*GPS:* ${ocorrenciaSelecionada.coordenadas}`)
        }
        if (urlRotaOc) {
            linhas.push(`*ROTA:* ${urlRotaOc}`)
        }
        if (ocorrenciaSelecionada?.quadro_clinico) {
            linhas.push(`*QUADRO CLÍNICO:* ${ocorrenciaSelecionada.quadro_clinico}`)
        }
        if (ocorrenciaSelecionada?.conduta_regulacao) {
            linhas.push(`*CONDUTA/DESTINO:* ${ocorrenciaSelecionada.conduta_regulacao}`)
        }
        linhas.push(`*RECURSOS:* ${resumoReqs}`)

        return linhas.join('\n')
    }

    async function handleCompartilharWhatsApp() {
        const texto = montarTextoWhatsApp()
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(texto)
            }
        } catch {
            // ignora falha de clipboard
        }
        const urlWa = `https://wa.me/?text=${encodeURIComponent(texto)}`
        window.open(urlWa, '_blank', 'noopener,noreferrer')
        setMensagemModal?.('Resumo formatado para WhatsApp copiado e aberto para compartilhamento.')
    }

    async function handleSelecionarRecursoNoPopup(rec) {
        if (!podeEditar || salvandoSecao || !solicitacaoPreparando) return
        const reqItem = solicitacaoPreparando
        const recursoPedidoUpper = (reqItem.recurso || 'RECURSO').toUpperCase()
        const isAlternativo = rec.tipoUpper !== recursoPedidoUpper

        const infoDirecionamento = [
            `RECURSO SOLICITADO: ${reqItem.quantidade}x ${recursoPedidoUpper}`,
            `VTR SELECIONADA: ${rec.prefixoUpper} (${rec.origemTag} • ${rec.baseLotacao})`,
            typeof rec.distanciaKm === 'number' && Number.isFinite(rec.distanciaKm)
                ? `DISTÂNCIA ESTIMADA: ${rec.distanciaKm.toFixed(1)} KM`
                : '',
            isAlternativo ? `ENVIO PROVISÓRIO/ALTERNATIVO (PEDIDO INICIAL: ${recursoPedidoUpper})` : '',
            reqItem.paciente_nome
                ? `PACIENTE: ${reqItem.paciente_info?.nome || reqItem.paciente_nome}`
                : 'PACIENTE: SEM PACIENTE ESPECÍFICO',
            reqItem.observacao
                ? `OBS/IDENTIFICAÇÃO: ${reqItem.observacao}`
                : '',
        ]
            .filter(Boolean)
            .join(' • ')

        setViaturaParaEmpenhar(rec.prefixoUpper)
        setEditRadio((prev) =>
            prev
                ? {
                    ...prev,
                    observacao_radio: prev.observacao_radio
                        ? `${prev.observacao_radio}\n${infoDirecionamento}`
                        : infoDirecionamento,
                }
                : prev
        )

        setSolicitacaoPreparando(null)
        await handleEmpenharViatura?.(rec.prefixoUpper, reqItem)
    }

    return (
        <div className="space-y-4">
            {!podeEditar && (
                <div className="bg-yellow-500/10 border border-yellow-500/40 text-yellow-200 text-xs p-2.5 rounded-lg flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                        {ocorrenciaFinalizada
                            ? 'Ocorrência finalizada: despacho, empenho de recursos e dados do rádio em modo somente leitura.'
                            : 'Apenas Rádio Operadores, Médicos Reguladores, Coordenadores e Gestores podem empenhar viaturas e lançar códigos J / QTA.'}
                    </span>
                </div>
            )}

            {(ocorrenciaSelecionada?.apoio_policia || ocorrenciaSelecionada?.apoio_cobom_resgate) && (
                <div className="bg-amber-950/35 border border-qth-orange rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-qth-orange uppercase">
                        AVISO DA REGULAÇÃO — ACIONAMENTO DE APOIO SOLICITADO
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        {ocorrenciaSelecionada?.apoio_policia && (
                            <span className="text-[11px] font-extrabold px-2.5 py-1 rounded bg-sky-700 text-white border border-sky-300 uppercase">
                                APOIO POLÍCIA
                            </span>
                        )}
                        {ocorrenciaSelecionada?.apoio_cobom_resgate && (
                            <span className="text-[11px] font-extrabold px-2.5 py-1 rounded bg-amber-700 text-white border border-amber-300 uppercase">
                                APOIO COBOM / RESGATE
                            </span>
                        )}
                    </div>
                </div>
            )}

            <div className="bg-qth-bg/75 border border-slate-700 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/70 pb-2">
                    <div>
                        <h4 className="text-xs font-extrabold text-qth-orange uppercase">
                            Dados Consolidados (TARM + Regulação) para Despacho e Rota
                        </h4>
                        <p className="text-[10px] text-slate-400">
                            Referência operacional completa para empenho, rotas e envio a recursos sem o app.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={handleCompartilharWhatsApp}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                        <Share2 className="w-3.5 h-3.5" />
                        COMPARTILHAR WHATSAPP
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    <div className="bg-qth-card border border-slate-700/80 rounded-lg p-2.5 space-y-1">
                        <p className="text-[10px] font-extrabold text-sky-300 uppercase">
                            Chamado & Localização (TARM)
                        </p>
                        <p className="font-bold text-white uppercase">
                            {naturezaOc} • {ocorrenciaSelecionada?.tipo_local || '—'} •{' '}
                            {ocorrenciaSelecionada?.numero_vitimas || 1} VÍTIMA(S)
                        </p>
                        <p className="text-[11px] text-slate-300 uppercase">
                            MOTIVO: {ocorrenciaSelecionada?.motivo || '—'}
                        </p>
                        <p className="text-[11px] text-slate-300 uppercase">
                            ENDEREÇO: {enderecoOc}
                        </p>
                        {ocorrenciaSelecionada?.coordenadas && (
                            <p className="text-[11px] text-sky-300 font-mono">
                                GPS: {ocorrenciaSelecionada.coordenadas}
                            </p>
                        )}
                    </div>

                    <div className="bg-qth-card border border-slate-700/80 rounded-lg p-2.5 space-y-1">
                        <p className="text-[10px] font-extrabold text-qth-orange uppercase">
                            Rota / Transferência
                        </p>
                        {isTransferencia ? (
                            <>
                                <p className="text-[11px] text-slate-200 uppercase">
                                    <strong>ORIGEM:</strong> {origemOc || 'NÃO INFORMADA'}
                                </p>
                                <p className="text-[11px] text-emerald-300 uppercase">
                                    <strong>DESTINO:</strong> {destinoOc || 'AGUARDANDO REGULADOR'}
                                </p>
                            </>
                        ) : (
                            <p className="text-[11px] text-slate-200 uppercase">
                                <strong>LOCAL DE ATENDIMENTO:</strong> {enderecoOc}
                            </p>
                        )}
                        {urlRotaOc && (
                            <a
                                href={urlRotaOc}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-block text-[11px] font-bold text-sky-400 hover:underline pt-0.5"
                            >
                                Abrir link de rota ↗
                            </a>
                        )}
                    </div>

                    <div className="bg-qth-card border border-slate-700/80 rounded-lg p-2.5 space-y-1">
                        <p className="text-[10px] font-extrabold text-qth-orange uppercase">
                            Orientações da Regulação
                        </p>
                        <p className="text-[11px] text-slate-200">
                            <strong>QUADRO:</strong>{' '}
                            {ocorrenciaSelecionada?.quadro_clinico || 'Não informado'}
                        </p>
                        <p className="text-[11px] text-slate-200">
                            <strong>CONDUTA:</strong>{' '}
                            {ocorrenciaSelecionada?.conduta_regulacao || 'Não informada'}
                        </p>
                    </div>
                </div>
            </div>

            {renderPainelBalancoVitimas(ocorrenciaSelecionada, empenhosAtivos, {
                permitirEditarVtr: podeEditar,
            })}

            {solicitacoesPendentes.length > 0 && (
                <div className="bg-qth-bg/75 border border-sky-500/40 rounded-xl p-3 space-y-2">
                    <p className="text-[11px] font-extrabold text-sky-300 uppercase">
                        Solicitações da Regulação para Despacho
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {solicitacoesPendentes.map((reqItem, idxReq) => {
                            const vinculosProprios = Array.isArray(reqItem.recursos_empenhados_vinculados)
                                ? reqItem.recursos_empenhados_vinculados
                                : []
                            const podeRemoverEstaSolicitacao = vinculosProprios.length > 0

                            return (
                                <div
                                    key={reqItem.id || idxReq}
                                    className="bg-qth-card border border-slate-700 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2"
                                >
                                    <div className="space-y-0.5">
                                        <p className="text-xs font-extrabold text-white uppercase">
                                            {reqItem.quantidade}x {reqItem.recurso || 'RECURSO'}
                                        </p>
                                        {reqItem.paciente_nome && (
                                            <p className="text-[10px] font-bold text-sky-300 uppercase">
                                                PACIENTE: {reqItem.paciente_info?.nome || reqItem.paciente_nome}
                                            </p>
                                        )}
                                        {reqItem.observacao && (
                                            <p className="text-[10px] text-slate-300 uppercase">
                                                IDENTIFICAÇÃO / OBS: {reqItem.observacao}
                                            </p>
                                        )}
                                        {podeRemoverEstaSolicitacao && (
                                            <p className="text-[10px] font-bold text-amber-300 uppercase">
                                                EMPENHADO DIVERSO: {vinculosProprios.map((v) => `${v.prefixo} (${v.tipo})`).join(', ')}
                                            </p>
                                        )}
                                    </div>

                                    {podeEditar && (
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                disabled={salvandoSecao}
                                                onClick={() => setSolicitacaoPreparando(reqItem)}
                                                className="bg-qth-orange hover:bg-orange-600 disabled:opacity-50 text-white font-bold px-2.5 py-1.5 rounded-lg text-[10px] uppercase cursor-pointer"
                                            >
                                                PREPARAR EMPENHO
                                            </button>

                                            {podeRemoverEstaSolicitacao && (
                                                <button
                                                    type="button"
                                                    disabled={salvandoSecao}
                                                    onClick={() => handleRemoverSolicitacaoDespacho?.(reqItem)}
                                                    className="p-1.5 rounded-lg bg-qth-red/20 hover:bg-qth-red text-red-300 hover:text-white cursor-pointer disabled:opacity-50"
                                                    title="Remover solicitação após recurso empenhado"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </div>
            )}

            {solicitacaoPreparando && podeEditar && (
                <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-3">
                    <div className="bg-qth-card border border-slate-600 rounded-2xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden shadow-2xl">
                        <div className="bg-qth-bg border-b border-slate-700 px-4 py-3 flex items-center justify-between gap-2">
                            <div>
                                <p className="text-xs font-extrabold text-qth-orange uppercase">
                                    PREPARAR EMPENHO • SOLICITADO: {solicitacaoPreparando.quantidade}x{' '}
                                    {solicitacaoPreparando.recurso || 'RECURSO'}
                                </p>
                                <p className="text-[10px] text-slate-400 uppercase">
                                    {solicitacaoPreparando.paciente_nome
                                        ? `PACIENTE: ${solicitacaoPreparando.paciente_info?.nome || solicitacaoPreparando.paciente_nome} • `
                                        : 'PACIENTE: SEM PACIENTE ESPECÍFICO • '}
                                    {coordsOcorrencia
                                        ? 'PRIORIDADE: PROXIMIDADE (1º) › STATUS / TIPO (2º)'
                                        : 'SEM COORDENADAS NA OCORRÊNCIA — FALLBACK POR STATUS / TIPO'}
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => setSolicitacaoPreparando(null)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-qth-red text-slate-200 hover:text-white cursor-pointer"
                                title="Fechar lista de recursos"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-3 overflow-y-auto space-y-1.5 flex-1">
                            {recursosOrdenadosPopup.length === 0 ? (
                                <p className="text-xs text-slate-400 text-center py-6">
                                    Nenhum recurso cadastrado na frota.
                                </p>
                            ) : (
                                recursosOrdenadosPopup.map((rec) => {
                                    const pillClasse = rec.estadoResumo.isOfflineApp
                                        ? 'bg-qth-red/25 text-red-300 border-red-500/60'
                                        : rec.meta.pillClass
                                    const temDist =
                                        typeof rec.distanciaKm === 'number' &&
                                        Number.isFinite(rec.distanciaKm)

                                    return (
                                        <div key={rec.id} className="space-y-1">
                                            <button
                                                type="button"
                                                disabled={salvandoSecao}
                                                onClick={() => handleSelecionarRecursoNoPopup(rec)}
                                                className={`w-full px-3 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 text-[11px] font-extrabold uppercase transition-all cursor-pointer disabled:opacity-50 ${rec.meta.rowClass} hover:brightness-110`}
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="truncate">{rec.prefixoUpper}</span>
                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-black/35 text-white border border-white/15 shrink-0">
                                                        {rec.origemTag} • {rec.tipoUpper}
                                                    </span>
                                                    <span className="text-[10px] text-slate-200/90 truncate flex items-center gap-1">
                                                        <MapPin className="w-3 h-3 shrink-0 opacity-80" />
                                                        {rec.baseLotacao}
                                                    </span>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {temDist && (
                                                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-500/40">
                                                            {rec.distanciaKm.toFixed(1)} KM
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`text-[9px] px-1.5 py-0.5 rounded border ${pillClasse}`}
                                                    >
                                                        {rec.estadoResumo.statusTexto}
                                                    </span>
                                                </div>
                                            </button>
                                        </div>
                                    )
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-8 space-y-4">
                    <div className="bg-qth-bg/70 border border-slate-700 rounded-xl p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-xs font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
                                <Truck className="w-4 h-4" />
                                Empenho Multi-VTR ({empenhosVisiveisCards.length} vinculada(s) • {empenhosAtivos.length} ativa(s))
                            </h4>

                            {podeEditar && (
                                <div className="flex items-center gap-2">
                                    <div className="w-48">
                                        <SelectPesquisavel
                                            opcoes={viaturas.map((v) => v.prefixo.toUpperCase())}
                                            valor={viaturaParaEmpenhar}
                                            permiteTextoLivre={true}
                                            onChange={setViaturaParaEmpenhar}
                                            placeholder="SELECIONAR OU DIGITAR..."
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        disabled={salvandoSecao || !viaturaParaEmpenhar}
                                        onClick={() => handleEmpenharViatura?.()}
                                        className="bg-qth-orange hover:bg-orange-600 disabled:opacity-50 text-white font-bold px-3 py-2 rounded-lg text-xs cursor-pointer"
                                    >
                                        EMPENHAR VTR
                                    </button>
                                </div>
                            )}
                        </div>

                        {empenhosVisiveisCards.length === 0 ? (
                            <p className="text-xs text-slate-400">
                                Nenhuma viatura empenhada nesta ocorrência.
                            </p>
                        ) : (
                            <div className="space-y-3">
                                {empenhosVisiveisCards.map((emp) => {
                                    const coresEmp = normalizarCoresVtr(emp.vitimas_cores)
                                    const draftVtr = obterDraftVtr(emp)
                                    const infoDir = obterInfoDirecionamentoCard(emp)
                                    const vtrObj =
                                        mapaVtrsPorId.mapaId.get(emp.viatura_id) ||
                                        mapaVtrsPorId.mapaPref.get(String(emp.prefixo || '').trim().toUpperCase()) ||
                                        null
                                    const origemTag = obterEtiquetaOrigemRecurso(vtrObj)
                                    const emQta = isEmpenhoEmQta(emp)
                                    const statusAtualEmp = String(
                                        draftVtr.status_empenho || emp.status_empenho || ''
                                    )
                                        .trim()
                                        .toUpperCase()
                                    const statusSelectLimpo = statusAtualEmp
                                        .replace(/\s*\[QTA\]\s*/gi, '')
                                        .trim()
                                    const isEmpEncerrado = STATUS_ENCERRADOS_EMP.has(statusSelectLimpo)
                                    const podeEditarEsteCard = podeEditar && !isEmpEncerrado
                                    const podeExibirLixeira =
                                        podeEditarEsteCard &&
                                        !emQta &&
                                        !STATUS_SEM_LIXEIRA_APOS_SAUDE.has(statusSelectLimpo)

                                    const kmInicialValor = draftVtr.km_saida ?? emp.km_saida ?? ''
                                    const kmFinalValor = draftVtr.km_chegada ?? emp.km_chegada ?? ''

                                    return (
                                        <div
                                            key={emp.id}
                                            className={`bg-qth-card border rounded-xl p-3 space-y-3 ${isEmpEncerrado
                                                    ? 'border-slate-700/75 opacity-95'
                                                    : 'border-slate-700'
                                                }`}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <div>
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <p className="text-xs font-extrabold text-white uppercase">
                                                            {emp.prefixo}
                                                        </p>
                                                        <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-600 uppercase">
                                                            {origemTag}
                                                        </span>
                                                        {emQta && !isEmpEncerrado && (
                                                            <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/50 uppercase">
                                                                [QTA] • AGUARDANDO CONCLUSÃO
                                                            </span>
                                                        )}
                                                        {isEmpEncerrado && (
                                                            <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 uppercase">
                                                                SOMENTE LEITURA
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[10px] text-slate-400 uppercase mt-0.5">
                                                        ACION: {draftVtr.h_acionamento || '--:--'} • SAÍDA:{' '}
                                                        {draftVtr.h_saida_base || '--:--'} • QTH:{' '}
                                                        {draftVtr.h_chegada_qth || '--:--'} • SAÚDE:{' '}
                                                        {draftVtr.h_chegada_saude || '--:--'} • KM:{' '}
                                                        {kmInicialValor || '--'} → {kmFinalValor || '--'}
                                                    </p>
                                                </div>

                                                <div className="flex items-center gap-2">
                                                    <div className="w-52">
                                                        <SelectPesquisavel
                                                            opcoes={OPCOES_STATUS_VTR_SEM_QTA}
                                                            valor={statusSelectLimpo}
                                                            disabled={!podeEditarEsteCard}
                                                            onChange={(novoSt) =>
                                                                podeEditarEsteCard &&
                                                                handleAtualizarStatusEmpenho(
                                                                    emp,
                                                                    emQta ? `${novoSt} [QTA]` : novoSt
                                                                )
                                                            }
                                                        />
                                                    </div>

                                                    {podeExibirLixeira && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDesvincularEmpenho(emp)}
                                                            className="p-2 rounded-lg bg-qth-red/20 hover:bg-qth-red text-red-300 hover:text-white cursor-pointer"
                                                            title="Remover viatura do empenho (QTA)"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="bg-qth-bg/85 border border-slate-700/80 rounded-lg px-3 py-2 space-y-0.5">
                                                <p
                                                    className={`text-[11px] font-extrabold uppercase ${infoDir.semPacienteEspecifico
                                                        ? 'text-amber-300'
                                                        : 'text-sky-300'
                                                        }`}
                                                >
                                                    PACIENTE: {infoDir.pacienteLabel}
                                                    {infoDir.recursoSolicitadoLabel
                                                        ? ` • PEDIDO: ${infoDir.recursoSolicitadoLabel}`
                                                        : ''}
                                                </p>
                                                <p className="text-[10px] text-slate-300 uppercase">
                                                    IDENTIFICAÇÃO / OBS: {infoDir.observacaoLabel || '—'}
                                                </p>
                                            </div>

                                            <div className="bg-qth-bg/75 border border-slate-700/70 rounded-lg p-2.5 space-y-2">
                                                <p className="text-[10px] font-bold text-qth-orange uppercase flex items-center gap-1">
                                                    <Clock className="w-3 h-3" />
                                                    Registro de Horários e KM Individual ({emp.prefixo})
                                                </p>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                    {[
                                                        { key: 'h_acionamento', label: 'Acionamento', valor: draftVtr.h_acionamento || '' },
                                                        { key: 'h_saida_base', label: 'Saída Base', valor: draftVtr.h_saida_base || '' },
                                                        { key: 'h_chegada_qth', label: 'Chegada QTH', valor: draftVtr.h_chegada_qth || '' },
                                                        { key: 'h_saida_qth', label: 'Saída QTH', valor: draftVtr.h_saida_qth || '' },
                                                        { key: 'h_chegada_saude', label: 'Cheg. Saúde', valor: draftVtr.h_chegada_saude || '' },
                                                        { key: 'h_saida_saude', label: 'Saída Saúde', valor: draftVtr.h_saida_saude || '' },
                                                        { key: 'h_encerramento', label: 'Encerramento', valor: draftVtr.h_encerramento || '' },
                                                        { key: 'km_saida', label: 'KM Inicial', valor: kmInicialValor },
                                                        { key: 'km_chegada', label: 'KM Final', valor: kmFinalValor },
                                                    ].map((h) => (
                                                        <div key={h.key}>
                                                            <span className="block text-[9px] font-bold text-slate-300 mb-1 uppercase">
                                                                {h.label}
                                                            </span>
                                                            <div
                                                                aria-readonly="true"
                                                                className="w-full min-h-[30px] bg-qth-card/70 border border-slate-700/90 rounded px-2 py-1 text-xs font-mono font-semibold text-slate-200 flex items-center select-all"
                                                            >
                                                                {h.valor}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700/60">
                                                <span className="text-[10px] font-bold text-slate-300 uppercase mr-1">
                                                    Vítimas na VTR:
                                                </span>
                                                {CORES_START.map((cor) => (
                                                    <div
                                                        key={cor.id}
                                                        className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-extrabold ${cor.chip}`}
                                                    >
                                                        <span>{cor.label}:</span>
                                                        <span>{coresEmp[cor.id] || 0}</span>
                                                        {podeEditarEsteCard && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={
                                                                        salvandoSecao || (coresEmp[cor.id] || 0) <= 0
                                                                    }
                                                                    onClick={() => handleAlterarCorVtr(emp, cor.id, -1)}
                                                                    className="ml-1 px-1.5 py-0.5 rounded bg-black/40 hover:bg-black/70 disabled:opacity-30 cursor-pointer"
                                                                >
                                                                    -
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={salvandoSecao}
                                                                    onClick={() => handleAlterarCorVtr(emp, cor.id, 1)}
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

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <SelectPesquisavel
                            label="Status da Ocorrência"
                            opcoes={STATUS_OCORRENCIA_OPCOES}
                            valor={editRadio.status_ocorrencia || 'PENDENTE'}
                            disabled={!podeEditar}
                            onChange={(val) =>
                                setEditRadio({ ...editRadio, status_ocorrencia: val })
                            }
                        />

                        <SelectPesquisavel
                            label="Código J"
                            opcoes={CODIGOS_J}
                            valor={editRadio.codigo_j || ''}
                            disabled={!podeEditar}
                            permiteTextoLivre={true}
                            placeholder="SELECIONE OU DIGITE CÓDIGO J"
                            onChange={(val) => setEditRadio({ ...editRadio, codigo_j: val })}
                        />

                        <SelectPesquisavel
                            label="Código QTA"
                            opcoes={CODIGOS_QTA}
                            valor={editRadio.codigo_qta || ''}
                            disabled={!podeEditar}
                            permiteTextoLivre={true}
                            placeholder="SELECIONE OU DIGITE QTA"
                            onChange={(val) => setEditRadio({ ...editRadio, codigo_qta: val })}
                        />
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                            Observações do Rádio Operador
                        </label>
                        <textarea
                            rows={2}
                            disabled={!podeEditar}
                            value={editRadio.observacao_radio || ''}
                            onChange={(e) =>
                                setEditRadio({
                                    ...editRadio,
                                    observacao_radio: e.target.value,
                                })
                            }
                            className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg p-3 text-xs text-white disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                        />
                    </div>

                    {podeEditar && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                                type="button"
                                disabled={salvandoSecao}
                                onClick={() => handleSalvarRadio('CANCELADA')}
                                className="bg-qth-red/25 hover:bg-qth-red text-red-200 hover:text-white font-bold px-3.5 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                            >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                CANCELAR / QTA
                            </button>

                            <button
                                type="button"
                                disabled={salvandoSecao || !podeFinalizarOcorrencia}
                                onClick={() => handleSalvarRadio('FINALIZADA')}
                                title={
                                    podeFinalizarOcorrencia
                                        ? 'Finalizar ocorrência'
                                        : 'Aguarde os recursos ativos entrarem em QTA ou serem encerrados'
                                }
                                className="bg-qth-blue hover:bg-blue-700 disabled:opacity-50 text-white font-bold px-3.5 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                            >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                FINALIZAR OCORRÊNCIA
                            </button>

                            <button
                                type="button"
                                disabled={salvandoSecao}
                                onClick={() => handleSalvarRadio(null)}
                                className="bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                            >
                                <Save className="w-3.5 h-3.5" />
                                {salvandoSecao ? 'SALVANDO...' : 'SALVAR RÁDIO'}
                            </button>
                        </div>
                    )}
                </div>

                <div className="lg:col-span-4 bg-qth-bg/75 border border-slate-700 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-700/70 pb-2">
                        <span className="text-xs font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5" />
                            Recursos ({recomendacaoPainelLateral.recursos.length})
                        </span>
                        <span className="text-[9px] font-bold text-slate-400 uppercase">
                            {recomendacaoPainelLateral.proximidadeAtiva
                                ? 'DISTÂNCIA › STATUS'
                                : 'DISP › EMP › BAIX'}
                        </span>
                    </div>

                    <p className="text-[10px] text-slate-400">
                        {!recomendacaoPainelLateral.proximidadeAtiva
                            ? 'Ocorrência sem coordenadas ou geolocalização indisponível: ordenação por status.'
                            : podeEditar
                                ? 'Ordenado por proximidade ao local e status. Clique para selecionar.'
                                : 'Lista de recursos em modo somente leitura.'}
                    </p>

                    <div className="space-y-1.5 max-h-[460px] overflow-y-auto pr-0.5">
                        {recomendacaoPainelLateral.recursos.map((rec) => {
                            const selecionado =
                                podeEditar && viaturaParaEmpenhar.toUpperCase() === rec.prefixoUpper
                            const origemTag = obterEtiquetaOrigemRecurso(rec)
                            const vinculo =
                                vinculoAtivoPorViatura.get(rec?.id) ||
                                vinculoAtivoPorViatura.get(rec.prefixoUpper) ||
                                null
                            const estadoResumo = obterResumoEstadoRecurso(rec, vinculo?.empenho || null)
                            const pillClasse = estadoResumo.isOfflineApp
                                ? 'bg-qth-red/25 text-red-300 border-red-500/60'
                                : rec.meta.pillClass
                            const temDist =
                                typeof rec.distanciaKm === 'number' &&
                                Number.isFinite(rec.distanciaKm)

                            return (
                                <button
                                    key={rec.id}
                                    type="button"
                                    disabled={!podeEditar}
                                    onClick={() => {
                                        if (podeEditar) {
                                            setViaturaParaEmpenhar(rec.prefixoUpper)
                                        }
                                    }}
                                    className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 text-[11px] font-extrabold uppercase transition-all ${podeEditar ? 'cursor-pointer' : 'cursor-default opacity-85'
                                        } ${rec.meta.rowClass
                                        } ${selecionado
                                            ? 'ring-2 ring-qth-orange border-qth-orange'
                                            : podeEditar
                                                ? 'hover:brightness-110'
                                                : ''
                                        }`}
                                >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="truncate">{rec.prefixoUpper}</span>
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-black/35 text-slate-200 border border-white/10 shrink-0">
                                            {origemTag}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        {temDist && (
                                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-500/40">
                                                {rec.distanciaKm.toFixed(1)} KM
                                            </span>
                                        )}
                                        <span
                                            className={`text-[9px] px-1.5 py-0.5 rounded border ${pillClasse}`}
                                        >
                                            {estadoResumo.statusTexto}
                                        </span>
                                    </div>
                                </button>
                            )
                        })}
                    </div>
                </div>
            </div>
        </div>
    )
}
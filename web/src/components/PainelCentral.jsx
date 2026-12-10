import { useEffect, useState, useMemo, useRef, lazy, Suspense } from 'react'
import { supabase } from '../lib/supabase'
import { registrarAuditoria, registrarAlteracoesEmLote } from '../lib/auditoria'
import {
    exportarRelatorioInternoCsv,
    exportarRelatorioInternoExcel,
    exportarRelatorioInternoWord,
    exportarRelatorioInternoPdfImpressao,
} from '../utils/exportadoresRelatoriosInternos'
import FiltroMultiSelecao from './FiltroMultiSelecao'
import FormNovaOcorrencia from './FormNovaOcorrencia'
import ModalOcorrencia from './ModalOcorrencia'
import NotificacoesRecusaVtr from './NotificacoesRecusaVtr'
import cidadesData from '../data/cidades.json'
import {
    PRIORIDADES,
    SUB_ABAS_STATUS,
    NATUREZAS_ATENDIMENTO,
    somarCoresVtr,
    normalizarPacientesVtr,
    obterGrupoDisponibilidadeVtr,
    obterEstiloRecursoMiniPainel,
    criarFormInicialPerfil,
    extrairLatLngDeTexto,
    construirUrlRota,
    obterMetaPrioridade,
    formatarEnderecoOcorrencia,
    obterCidadePrincipal,
    calcularBalancoVitimas,
} from '../utils/painelCentralHelpers'
import {
    executarEmpenharViatura,
    executarAtualizarStatusEmpenho,
    executarAlterarHorarioEStatusVtr,
    executarSalvarHorariosVtr,
    executarDesvincularEmpenho,
    executarSolicitarRemanejamento,
    executarCancelarRemanejamento,
    executarSalvarRadio,
    executarAlterarCorVtr,
    renderizarPainelBalancoVitimas,
} from '../utils/despachoRadioHandlers.jsx'
import {
    Radio,
    Plus,
    Search,
    RotateCcw,
    X,
    MapPin,
    Users,
    Trash2,
    Navigation,
    Building2,
    Truck,
    Download,
    FileSpreadsheet,
    FileText,
    Printer,
    Calendar,
} from 'lucide-react'

const AbaPlantoesTripulacoes = lazy(() => import('./AbaPlantoesTripulacoes'))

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

function extrairChaveDataIsoOcorrencia(oc) {
    const raw = oc?.atualizado_em || oc?.criado_em || ''
    if (!raw) return ''
    const dt = new Date(raw)
    if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10)
    const yyyy = dt.getFullYear()
    const mm = String(dt.getMonth() + 1).padStart(2, '0')
    const dd = String(dt.getDate()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}`
}

function obterDataHojeIsoLocal() {
    const dt = new Date()
    const yyyy = dt.getFullYear()
    const mm = String(dt.getMonth() + 1).padStart(2, '0')
    const dd = String(dt.getDate()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}`
}

function montarPayloadRegulacaoPreenchida(ocBase, regEstado, pacsCenaRaw) {
    const pacsCena = normalizarPacientesVtr(pacsCenaRaw)
    const primeiroPac = pacsCena.find((p) => {
        const campos = [
            p?.nome,
            p?.idade,
            p?.tipo_idade,
            p?.sexo,
            p?.cor_start,
            p?.hipotese_diagnostica,
            p?.destino,
            p?.recurso_indicado,
            p?.detalhamento,
            p?.quadro_clinico,
        ]
        return campos.some((v) => String(v || '').trim() !== '')
    }) || null

    const updates = {}

    const setSePreenchido = (chave, valor) => {
        if (valor === undefined || valor === null) return
        if (typeof valor === 'string') {
            const limpo = valor.trim()
            if (limpo !== '') updates[chave] = limpo
            return
        }
        if (typeof valor === 'boolean') {
            if (valor) updates[chave] = true
            return
        }
        if (typeof valor === 'number') {
            if (Number.isFinite(valor)) updates[chave] = valor
        }
    }

    if (regEstado && typeof regEstado === 'object') {
        setSePreenchido('prioridade', regEstado.prioridade ? String(regEstado.prioridade).toUpperCase() : '')
        setSePreenchido('protocolo_imv', Boolean(regEstado.protocolo_imv))
        setSePreenchido('apoio_policia', Boolean(regEstado.apoio_policia))
        setSePreenchido('apoio_cobom_resgate', Boolean(regEstado.apoio_cobom_resgate))
        setSePreenchido('classificacao_risco', regEstado.classificacao_risco ? String(regEstado.classificacao_risco).toUpperCase() : '')
        setSePreenchido('hipotese_diagnostica', regEstado.hipotese_diagnostica ? String(regEstado.hipotese_diagnostica).toUpperCase() : '')
        setSePreenchido('quadro_clinico', regEstado.quadro_clinico)
        setSePreenchido('recurso_indicado', regEstado.recurso_indicado ? String(regEstado.recurso_indicado).toUpperCase() : '')
        setSePreenchido('conduta_regulacao', regEstado.conduta_regulacao)
        setSePreenchido('destino_instituicao', regEstado.destino_instituicao ? String(regEstado.destino_instituicao).toUpperCase() : '')
        setSePreenchido('destino_uf', regEstado.destino_uf ? String(regEstado.destino_uf).toUpperCase() : '')
        setSePreenchido('destino_cidade', regEstado.destino_cidade ? String(regEstado.destino_cidade).toUpperCase() : '')
    }

    if (pacsCena.length > 0) {
        updates.pacientes_cena = pacsCena
    }

    if (primeiroPac) {
        setSePreenchido('nome_paciente', primeiroPac.nome ? String(primeiroPac.nome).toUpperCase() : '')
        setSePreenchido('idade_paciente', primeiroPac.idade)
        setSePreenchido('tipo_idade_paciente', primeiroPac.tipo_idade ? String(primeiroPac.tipo_idade).toUpperCase() : '')
        setSePreenchido('sexo_paciente', primeiroPac.sexo ? String(primeiroPac.sexo).toUpperCase() : '')
        if (!updates.hipotese_diagnostica && primeiroPac.hipotese_diagnostica) {
            setSePreenchido('hipotese_diagnostica', String(primeiroPac.hipotese_diagnostica).toUpperCase())
        }
        if (!updates.recurso_indicado && primeiroPac.recurso_indicado) {
            setSePreenchido('recurso_indicado', String(primeiroPac.recurso_indicado).toUpperCase())
        }
        if (!updates.destino_instituicao && primeiroPac.destino) {
            setSePreenchido('destino_instituicao', String(primeiroPac.destino).toUpperCase())
        }
        const detalhePac = primeiroPac.detalhamento || primeiroPac.quadro_clinico || ''
        if (!updates.quadro_clinico && detalhePac && !(ocBase?.quadro_clinico || '').trim()) {
            setSePreenchido('quadro_clinico', detalhePac)
        }
    }

    return updates
}

export default function PainelCentral({ perfil }) {
    const isMaster = Boolean(perfil?.is_platform_owner)
    const instituicaoId = perfil?.instituicao_id || null
    const cargo = (perfil?.cargo || '').toUpperCase()
    const userKey = perfil?.id || 'anonimo'
    const chaveRascunhoNova = `qth_rascunho_nova_oc_${userKey}`
    const chaveModalAberto = `qth_modal_oc_aberto_${userKey}`

    const podeCriarOuEditarTarm = [
        'TARM',
        'MEDICO REGULADOR',
        'COORDENADOR',
        'GESTOR',
    ].includes(cargo)

    const podeEditarRegulador = [
        'MEDICO REGULADOR',
        'COORDENADOR',
        'GESTOR',
    ].includes(cargo)

    const podeEditarClinicaPaciente = [
        'MEDICO REGULADOR',
        'COORDENADOR',
        'GESTOR',
        'MEDICO',
        'ENFERMEIRO',
        'TECNICO',
        'TRIPULANTE',
    ].includes(cargo)

    const podeEditarRadio = [
        'RADIO OPERADOR',
        'MEDICO REGULADOR',
        'COORDENADOR',
        'GESTOR',
    ].includes(cargo)

    const podeGerenciarPlantoes =
        isMaster || ['RADIO OPERADOR', 'COORDENADOR', 'GESTOR'].includes(cargo)

    const [ocorrencias, setOcorrencias] = useState([])
    const [empenhos, setEmpenhos] = useState([])
    const [evolucoes, setEvolucoes] = useState([])
    const [viaturas, setViaturas] = useState([])
    const [bases, setBases] = useState([])
    const [remanejamentos, setRemanejamentos] = useState([])
    const [plantoesAtivos, setPlantoesAtivos] = useState([])
    const [instituicoes, setInstituicoes] = useState([])
    const [carregando, setCarregando] = useState(true)

    const [notificacoesRecusaFechadas, setNotificacoesRecusaFechadas] = useState([])
    const [notificacoesRecusaReempenhadas, setNotificacoesRecusaReempenhadas] = useState([])

    const [promptOcorrenciaOrfa, setPromptOcorrenciaOrfa] = useState(null)
    const [viaturaSubstitutaOrfa, setViaturaSubstitutaOrfa] = useState('')

    const [rascunhosVtr, setRascunhosVtr] = useState({})
    const [novoPacientePorVtr, setNovoPacientePorVtr] = useState({})
    const [novaEvolucaoPorPaciente, setNovaEvolucaoPorPaciente] = useState({})

    const [novoPacienteCena, setNovoPacienteCena] = useState({
        nome: '',
        idade: '',
        tipo_idade: '',
        sexo: '',
        cor_start: '',
        destino: '',
        hipotese_diagnostica: '',
        detalhamento: '',
        recurso_indicado: '',
        quadro_clinico: '',
    })

    const [subAbaStatus, setSubAbaStatus] = useState('RESUMO_GERAL')
    const [chipsStatusGeral, setChipsStatusGeral] = useState([])
    const [filtroHojeAbertas, setFiltroHojeAbertas] = useState(false)

    const rascunhoSalvo = useMemo(() => {
        try {
            const bruto = localStorage.getItem(chaveRascunhoNova)
            return bruto ? JSON.parse(bruto) : null
        } catch {
            return null
        }
    }, [chaveRascunhoNova])

    const [mostrarFormNova, setMostrarFormNova] = useState(
        Boolean(rascunhoSalvo?.aberto)
    )
    const [formNova, setFormNova] = useState(() => ({
        ...criarFormInicialPerfil(perfil),
        ...(rascunhoSalvo?.form || {}),
    }))
    const [criandoOcorrencia, setCriandoOcorrencia] = useState(false)
    const [erroNova, setErroNova] = useState('')

    useEffect(() => {
        try {
            if (!mostrarFormNova) {
                localStorage.removeItem(chaveRascunhoNova)
                return
            }
            localStorage.setItem(
                chaveRascunhoNova,
                JSON.stringify({ aberto: true, form: formNova })
            )
        } catch {
            // ignora
        }
    }, [mostrarFormNova, formNova, chaveRascunhoNova])

    const [buscaTexto, setBuscaTexto] = useState('')
    const [filtroDataUnica, setFiltroDataUnica] = useState('')
    const [filtroDataInicio, setFiltroDataInicio] = useState('')
    const [filtroDataFim, setFiltroDataFim] = useState('')
    const [filtroInstituicoes, setFiltroInstituicoes] = useState([])
    const [filtroPrioridades, setFiltroPrioridades] = useState([])
    const [filtroNaturezas, setFiltroNaturezas] = useState([])
    const [filtroMunicipios, setFiltroMunicipios] = useState([])
    const [filtroViaturas, setFiltroViaturas] = useState([])
    const [filtroImv, setFiltroImv] = useState([])
    const [exportandoFormato, setExportandoFormato] = useState('')
    const [mensagemRelatorioCentral, setMensagemRelatorioCentral] = useState('')

    const modalSalvo = useMemo(() => {
        try {
            const bruto = localStorage.getItem(chaveModalAberto)
            return bruto ? JSON.parse(bruto) : null
        } catch {
            return null
        }
    }, [chaveModalAberto])

    const [ocorrenciaSelecionadaId, setOcorrenciaSelecionadaId] = useState(
        modalSalvo?.ocorrenciaId || null
    )
    const [abaInterna, setAbaInterna] = useState(modalSalvo?.abaInterna || 'RESUMO')

    useEffect(() => {
        try {
            if (!ocorrenciaSelecionadaId) {
                localStorage.removeItem(chaveModalAberto)
                return
            }
            localStorage.setItem(
                chaveModalAberto,
                JSON.stringify({ ocorrenciaId: ocorrenciaSelecionadaId, abaInterna })
            )
        } catch {
            // ignora
        }
    }, [ocorrenciaSelecionadaId, abaInterna, chaveModalAberto])

    const [editTarm, setEditTarm] = useState(null)
    const [editRegulador, setEditRegulador] = useState(null)
    const [editRadio, setEditRadio] = useState(null)
    const [novaEvolucaoTexto, setNovaEvolucaoTexto] = useState('')
    const [novoQuadroClinicoRapido, setNovoQuadroClinicoRapido] = useState('')
    const [viaturaParaEmpenhar, setViaturaParaEmpenhar] = useState('')
    const [salvandoSecao, setSalvandoSecao] = useState(false)
    const [mensagemModal, setMensagemModal] = useState('')

    const idInicializadoRef = useRef(null)

    const mapaInstituicoes = useMemo(() => {
        const mapa = {}
        for (const inst of instituicoes) {
            if (inst?.id) {
                mapa[inst.id] = (inst.sigla || inst.nome || '').toUpperCase()
            }
        }
        return mapa
    }, [instituicoes])

    const opcoesInstituicoesFiltro = useMemo(() => {
        return instituicoes
            .map((inst) => ({
                value: inst.id,
                label: (inst.sigla ? `${inst.sigla} - ${inst.nome}` : inst.nome || '').toUpperCase(),
            }))
            .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
    }, [instituicoes])

    const listaEstados = useMemo(
        () => (cidadesData?.estados || []).map((e) => e.sigla.toUpperCase()).sort(),
        []
    )

    function cidadesPorUf(uf) {
        const sigla = (uf || '').toUpperCase()
        const est = (cidadesData?.estados || []).find((e) => e.sigla.toUpperCase() === sigla)
        return est ? est.cidades.map((c) => c.toUpperCase()).sort() : []
    }

    const cidadesNovaUrb = useMemo(() => cidadesPorUf(formNova.estado), [formNova.estado])
    const cidadesNovaRod = useMemo(() => cidadesPorUf(formNova.rodovia_uf), [formNova.rodovia_uf])
    const cidadesNovaOrig = useMemo(() => cidadesPorUf(formNova.origem_uf), [formNova.origem_uf])
    const cidadesNovaDest = useMemo(() => cidadesPorUf(formNova.destino_uf), [formNova.destino_uf])

    const cidadesEditTarmUrb = useMemo(() => cidadesPorUf(editTarm?.estado), [editTarm?.estado])
    const cidadesEditTarmRod = useMemo(() => cidadesPorUf(editTarm?.rodovia_uf), [editTarm?.rodovia_uf])
    const cidadesEditTarmOrig = useMemo(() => cidadesPorUf(editTarm?.origem_uf), [editTarm?.origem_uf])
    const cidadesEditTarmDest = useMemo(() => cidadesPorUf(editTarm?.destino_uf), [editTarm?.destino_uf])

    useEffect(() => {
        carregarTudo({ silencioso: false })

        const canal = supabase
            .channel('central-ocorrencias-realtime')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'ocorrencias' }, () =>
                carregarTudo({ silencioso: true })
            )
            .on('postgres_changes', { event: '*', schema: 'public', table: 'ocorrencia_viaturas' }, () =>
                carregarTudo({ silencioso: true })
            )
            .on('postgres_changes', { event: '*', schema: 'public', table: 'ocorrencia_evolucoes' }, () =>
                carregarTudo({ silencioso: true })
            )
            .on('postgres_changes', { event: '*', schema: 'public', table: 'viaturas' }, () =>
                carregarTudo({ silencioso: true })
            )
            .on('postgres_changes', { event: '*', schema: 'public', table: 'bases_operacionais' }, () =>
                carregarTudo({ silencioso: true })
            )
            .on('postgres_changes', { event: '*', schema: 'public', table: 'viatura_remanejamentos' }, () =>
                carregarTudo({ silencioso: true })
            )
            .on('postgres_changes', { event: '*', schema: 'public', table: 'viatura_plantoes' }, () =>
                carregarTudo({ silencioso: true })
            )
            .subscribe()

        return () => {
            supabase.removeChannel(canal)
        }
    }, [isMaster, instituicaoId])

    async function carregarTudo({ silencioso = false } = {}) {
        if (!silencioso && ocorrencias.length === 0) {
            setCarregando(true)
        }

        let queryOc = supabase.from('ocorrencias').select('*').order('criado_em', { ascending: false })
        let queryEmp = supabase.from('ocorrencia_viaturas').select('*').order('criado_em', { ascending: true })
        let queryVtr = supabase
            .from('viaturas')
            .select('id, prefixo, tipo, base_id, cidade, base_cidade, estado, status, km_atual, instituicao_id, possui_app, app_logado, ultimo_ping_em')
            .order('prefixo', { ascending: true })
        let queryBases = supabase
            .from('bases_operacionais')
            .select('id, nome, cidade, uf, latitude, longitude, instituicao_id, ativa')
            .order('nome', { ascending: true })
        let queryRem = supabase
            .from('viatura_remanejamentos')
            .select('*')
            .eq('status', 'PENDENTE_ACEITE')
            .order('solicitado_em', { ascending: false })
        let queryPl = supabase
            .from('viatura_plantoes')
            .select('*')
            .eq('status', 'ATIVO')

        if (!isMaster && instituicaoId) {
            queryOc = queryOc.eq('instituicao_id', instituicaoId)
            queryEmp = queryEmp.eq('instituicao_id', instituicaoId)
            queryVtr = queryVtr.eq('instituicao_id', instituicaoId)
            queryBases = queryBases.eq('instituicao_id', instituicaoId)
            queryRem = queryRem.eq('instituicao_id', instituicaoId)
            queryPl = queryPl.eq('instituicao_id', instituicaoId)
        }

        const [
            { data: dataOc },
            { data: dataEmp },
            { data: dataEvo },
            { data: dataVtr },
            { data: dataBases },
            { data: dataRem },
            { data: dataPl },
            { data: dataInst },
        ] = await Promise.all([
            queryOc,
            queryEmp,
            supabase.from('ocorrencia_evolucoes').select('*').order('criado_em', { ascending: false }),
            queryVtr,
            queryBases,
            queryRem,
            queryPl,
            isMaster
                ? supabase.from('instituicoes').select('id, nome, sigla, ativa').order('nome', { ascending: true })
                : Promise.resolve({ data: [] }),
        ])

        if (dataOc) setOcorrencias(dataOc)
        if (dataEmp) {
            setEmpenhos(dataEmp)
            setRascunhosVtr((prev) => {
                const proximo = { ...prev }
                for (const emp of dataEmp) {
                    const pacsNormalizados = normalizarPacientesVtr(emp.pacientes_detalhes)
                    const bancoObj = {
                        status_empenho: emp.status_empenho || 'ACIONADA',
                        km_saida: emp.km_saida || '',
                        km_chegada: emp.km_chegada || '',
                        h_acionamento: emp.h_acionamento || '',
                        h_saida_base: emp.h_saida_base || '',
                        h_chegada_qth: emp.h_chegada_qth || '',
                        h_saida_qth: emp.h_saida_qth || '',
                        h_chegada_saude: emp.h_chegada_saude || '',
                        h_saida_saude: emp.h_saida_saude || '',
                        h_encerramento: emp.h_encerramento || '',
                        pacientes_detalhes: pacsNormalizados,
                    }
                    const atual = proximo[emp.id]
                    if (!atual) {
                        proximo[emp.id] = bancoObj
                    } else {
                        const mudouAlgo =
                            atual.status_empenho !== bancoObj.status_empenho ||
                            atual.km_saida !== bancoObj.km_saida ||
                            atual.km_chegada !== bancoObj.km_chegada ||
                            atual.h_acionamento !== bancoObj.h_acionamento ||
                            atual.h_saida_base !== bancoObj.h_saida_base ||
                            atual.h_chegada_qth !== bancoObj.h_chegada_qth ||
                            atual.h_saida_qth !== bancoObj.h_saida_qth ||
                            atual.h_chegada_saude !== bancoObj.h_chegada_saude ||
                            atual.h_saida_saude !== bancoObj.h_saida_saude ||
                            atual.h_encerramento !== bancoObj.h_encerramento ||
                            JSON.stringify(atual.pacientes_detalhes || []) !==
                            JSON.stringify(bancoObj.pacientes_detalhes || [])

                        if (mudouAlgo) {
                            proximo[emp.id] = bancoObj
                        }
                    }
                }
                return proximo
            })
        }
        if (dataEvo) setEvolucoes(dataEvo)
        if (dataVtr) setViaturas(dataVtr)
        if (dataBases) setBases(dataBases)
        if (dataRem) setRemanejamentos(dataRem)
        if (dataPl) setPlantoesAtivos(dataPl)
        if (dataInst) setInstituicoes(dataInst)
        setCarregando(false)
    }

    const notificacoesRecusaAtivas = useMemo(() => {
        if (!podeEditarRadio || !Array.isArray(empenhos) || empenhos.length === 0) {
            return []
        }

        const ocPorId = new Map((ocorrencias || []).map((o) => [o.id, o]))
        const nomeUsuarioAtual = String(perfil?.nome_completo || '').trim().toUpperCase()
        const idUsuarioAtual = String(perfil?.id || '').trim()

        return empenhos
            .filter((emp) => {
                if (!emp?.id) return false
                if (notificacoesRecusaFechadas.includes(emp.id)) return false
                if (notificacoesRecusaReempenhadas.includes(emp.id)) return false

                const st = String(emp.status_empenho || '').trim().toUpperCase()
                const dir = emp.direcionamento_solicitacao || {}
                if (st !== 'CANCELADA' || !dir?.recusado_condutor) return false

                const empPorId = String(emp.empenhado_por || '').trim()
                const empPorNome = String(emp.empenhado_por_nome || '').trim().toUpperCase()

                if (empPorId && idUsuarioAtual) {
                    return empPorId === idUsuarioAtual
                }
                if (empPorNome && nomeUsuarioAtual) {
                    return empPorNome === nomeUsuarioAtual
                }
                return true
            })
            .map((emp) => {
                const oc = ocPorId.get(emp.ocorrencia_id) || null
                return {
                    id: emp.id,
                    empenho: emp,
                    ocorrencia: oc,
                    prefixo: emp.prefixo || '',
                    numeroOcorrencia: oc?.numero_ocorrencia || '',
                    motivo: oc?.motivo || '',
                }
            })
    }, [
        podeEditarRadio,
        empenhos,
        ocorrencias,
        perfil?.id,
        perfil?.nome_completo,
        notificacoesRecusaFechadas,
        notificacoesRecusaReempenhadas,
    ])

    function fecharNotificacaoRecusa(notifId) {
        if (!notifId) return
        setNotificacoesRecusaFechadas((prev) => (prev.includes(notifId) ? prev : [...prev, notifId]))
    }

    async function handleReempenharNotificacaoRecusa(notif, textoMensagem = '') {
        if (!podeEditarRadio || !notif?.empenho) return
        const emp = notif.empenho
        const prefixoAlvo = String(emp.prefixo || notif.prefixo || '').trim().toUpperCase()
        if (!prefixoAlvo) return

        const ocAlvo =
            notif.ocorrencia ||
            ocorrencias.find((o) => o.id === emp.ocorrencia_id) || {
                id: emp.ocorrencia_id,
                numero_ocorrencia: notif.numeroOcorrencia || '',
                instituicao_id: emp.instituicao_id || instituicaoId || null,
                status_ocorrencia: 'PENDENTE',
                recursos_solicitados: [],
            }

        const empsDaOcAlvo = empenhos.filter((e) => e.ocorrencia_id === ocAlvo.id)

        await executarEmpenharViatura({
            perfil,
            podeEditarRadio,
            ocorrenciaSelecionada: ocAlvo,
            empenhosDaOcorrencia: empsDaOcAlvo,
            todosEmpenhos: empenhos,
            ocorrencias,
            viaturas,
            viaturaParaEmpenhar: prefixoAlvo,
            setViaturaParaEmpenhar: () => { },
            setEditRadio: () => { },
            setEditRegulador: () => { },
            setOcorrencias,
            setSalvandoSecao,
            setMensagemModal,
            horaAtualHhMm,
            normalizarRecursosSolicitados,
            carregarTudo,
            prefixoOverride: prefixoAlvo,
            motivoReempenho: textoMensagem,
        })

        setNotificacoesRecusaReempenhadas((prev) =>
            prev.includes(notif.id) ? prev : [...prev, notif.id]
        )
    }

    function handleSelecionarOutroRecursoRecusa(notif) {
        if (!notif) return
        fecharNotificacaoRecusa(notif.id)

        const ocAlvo =
            notif.ocorrencia || ocorrencias.find((o) => o.id === notif.empenho?.ocorrencia_id)

        if (ocAlvo) {
            abrirOcorrencia(ocAlvo, 'RADIO_OPERADOR')
        } else if (notif.empenho?.ocorrencia_id) {
            setOcorrenciaSelecionadaId(notif.empenho.ocorrencia_id)
            setAbaInterna('RADIO_OPERADOR')
        }
    }

    async function handleAlterarPrioridadeImediata(novaPrioridade) {
        if (!ocorrenciaSelecionada || salvandoSecao) return
        const podeAlterar = podeCriarOuEditarTarm || podeEditarRegulador
        if (!podeAlterar) return

        const prioLimpa = (novaPrioridade || 'MEDIA').toUpperCase()
        setSalvandoSecao(true)
        setMensagemModal('')

        try {
            const { error } = await supabase
                .from('ocorrencias')
                .update({
                    prioridade: prioLimpa,
                    atualizado_em: new Date().toISOString(),
                })
                .eq('id', ocorrenciaSelecionada.id)

            if (error) {
                setMensagemModal(`Erro ao atualizar prioridade: ${error.message}`)
            } else {
                const resAud = await registrarAlteracoesEmLote({
                    perfil,
                    tabela: 'ocorrencias',
                    registroId: ocorrenciaSelecionada.id,
                    anterior: ocorrenciaSelecionada,
                    novo: { prioridade: prioLimpa },
                    campos: ['prioridade'],
                })
                if (!resAud.ok) {
                    setMensagemModal('Prioridade alterada, mas houve falha na gravação da auditoria.')
                }

                setEditTarm((prev) => (prev ? { ...prev, prioridade: prioLimpa } : prev))
                setEditRegulador((prev) => (prev ? { ...prev, prioridade: prioLimpa } : prev))
                setOcorrencias((prev) =>
                    prev.map((o) =>
                        o.id === ocorrenciaSelecionada.id ? { ...o, prioridade: prioLimpa } : o
                    )
                )
                setMensagemModal(`Prioridade da ocorrência alterada para ${prioLimpa}.`)
                await carregarTudo({ silencioso: true })
            }
        } finally {
            setSalvandoSecao(false)
        }
    }

    function obterDraftVtr(emp) {
        const draft = rascunhosVtr[emp.id]
        if (draft) return draft
        return {
            status_empenho: emp.status_empenho || 'ACIONADA',
            km_saida: emp.km_saida || '',
            km_chegada: emp.km_chegada || '',
            h_acionamento: emp.h_acionamento || '',
            h_saida_base: emp.h_saida_base || '',
            h_chegada_qth: emp.h_chegada_qth || '',
            h_saida_qth: emp.h_saida_qth || '',
            h_chegada_saude: emp.h_chegada_saude || '',
            h_saida_saude: emp.h_saida_saude || '',
            h_encerramento: emp.h_encerramento || '',
            pacientes_detalhes: normalizarPacientesVtr(emp.pacientes_detalhes),
        }
    }

    function normalizarRecursosSolicitados(raw) {
        if (!Array.isArray(raw)) return []
        return raw.map((item, idx) => ({
            id: item?.id || `req-${idx}`,
            recurso: (item?.recurso || '').toUpperCase(),
            quantidade: Math.max(1, parseInt(item?.quantidade, 10) || 1),
            paciente_id: item?.paciente_id || '',
            paciente_nome: (item?.paciente_nome || '').toUpperCase(),
            paciente_info: item?.paciente_info || null,
            observacao: (item?.observacao || '').toUpperCase(),
            atendido: Boolean(item?.atendido),
            viaturas_vinculadas: Array.isArray(item?.viaturas_vinculadas) ? item.viaturas_vinculadas : [],
            recursos_empenhados_vinculados: Array.isArray(item?.recursos_empenhados_vinculados)
                ? item.recursos_empenhados_vinculados
                : [],
        }))
    }

    function anexarOuConsolidarRecursoParaPaciente(listaRecursosAtual, pacObj, recursoUpper) {
        const recursoLimpo = (recursoUpper || '').trim().toUpperCase()
        const baseLista = normalizarRecursosSolicitados(listaRecursosAtual)
        if (!pacObj) return baseLista

        const pacIdLimpo = pacObj.id || ''
        const semSolicitacaoAnteriorDoPaciente = baseLista.filter(
            (r) => !(!r.atendido && pacIdLimpo && (r.paciente_id || '') === pacIdLimpo)
        )

        if (!recursoLimpo) {
            return semSolicitacaoAnteriorDoPaciente
        }

        const pacInfo = {
            nome: pacObj.nome || '',
            idade: pacObj.idade || '',
            tipo_idade: pacObj.tipo_idade || '',
            sexo: pacObj.sexo || '',
            cor_start: pacObj.cor_start || '',
            destino: pacObj.destino || '',
            hipotese_diagnostica: pacObj.hipotese_diagnostica || '',
            quadro_clinico: pacObj.detalhamento || pacObj.quadro_clinico || '',
            vtr_origem: 'CENA / PRÉ-DESPACHO',
        }

        return [
            ...semSolicitacaoAnteriorDoPaciente,
            {
                id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                recurso: recursoLimpo,
                quantidade: 1,
                paciente_id: pacIdLimpo,
                paciente_nome: pacObj.nome || '',
                paciente_info: pacInfo,
                observacao: (pacObj.detalhamento || pacObj.hipotese_diagnostica || '').trim().toUpperCase(),
                atendido: false,
                viaturas_vinculadas: [],
            },
        ]
    }

    function consolidarRecursosPendentesDaCena(listaRecursosAtual, listaPacientesCena) {
        let atual = normalizarRecursosSolicitados(listaRecursosAtual)
        const pacs = normalizarPacientesVtr(listaPacientesCena)

        for (const pac of pacs) {
            const recLimpo = (pac.recurso_indicado || '').trim().toUpperCase()
            if (!recLimpo) continue
            const jaTemSolicitacaoDoPaciente = atual.some(
                (r) =>
                    !r.atendido &&
                    (r.paciente_id || '') === (pac.id || '') &&
                    (r.recurso || '').toUpperCase() === recLimpo
            )
            if (!jaTemSolicitacaoDoPaciente) {
                atual = anexarOuConsolidarRecursoParaPaciente(atual, pac, recLimpo)
            }
        }

        return atual
    }

    function atualizarDraftVtr(empId, empBase, patch) {
        setRascunhosVtr((prev) => {
            const atual = prev[empId] || {
                status_empenho: empBase.status_empenho || 'ACIONADA',
                km_saida: empBase.km_saida || '',
                km_chegada: empBase.km_chegada || '',
                h_acionamento: empBase.h_acionamento || '',
                h_saida_base: empBase.h_saida_base || '',
                h_chegada_qth: empBase.h_chegada_qth || '',
                h_saida_qth: empBase.h_saida_qth || '',
                h_chegada_saude: empBase.h_chegada_saude || '',
                h_saida_saude: empBase.h_saida_saude || '',
                h_encerramento: empBase.h_encerramento || '',
                pacientes_detalhes: normalizarPacientesVtr(empBase.pacientes_detalhes),
            }
            return {
                ...prev,
                [empId]: {
                    ...atual,
                    ...(typeof patch === 'function' ? patch(atual) : patch),
                },
            }
        })
    }

    const ocorrenciaSelecionada = useMemo(
        () => ocorrencias.find((o) => o.id === ocorrenciaSelecionadaId) || null,
        [ocorrencias, ocorrenciaSelecionadaId]
    )

    const pacientesCenaOcorrencia = useMemo(() => {
        if (!ocorrenciaSelecionadaId) return []
        if (Array.isArray(ocorrenciaSelecionada?.pacientes_cena)) {
            return normalizarPacientesVtr(ocorrenciaSelecionada.pacientes_cena)
        }
        return []
    }, [ocorrenciaSelecionadaId, ocorrenciaSelecionada])

    function popularFormulariosModal(oc) {
        setEditTarm({ ...oc })
        const pacsCenaSalvos = Array.isArray(oc.pacientes_cena) ? oc.pacientes_cena : []

        setEditRegulador({
            prioridade: oc.prioridade || 'MEDIA',
            protocolo_imv: Boolean(oc.protocolo_imv),
            apoio_policia: Boolean(oc.apoio_policia),
            apoio_cobom_resgate: Boolean(oc.apoio_cobom_resgate),
            recursos_solicitados: normalizarRecursosSolicitados(oc.recursos_solicitados),
            pacientes_cena: normalizarPacientesVtr(pacsCenaSalvos),
            numero_vitimas: Math.max(1, parseInt(oc.numero_vitimas, 10) || 1),
            vitimas_meios_proprios: Math.max(0, parseInt(oc.vitimas_meios_proprios, 10) || 0),
            vitimas_terceiros: Math.max(0, parseInt(oc.vitimas_terceiros, 10) || 0),
            vitimas_obito_local: Math.max(
                0,
                parseInt(oc.vitimas_obito_local, 10) || 0
            ),
            classificacao_risco: oc.classificacao_risco || '',
            hipotese_diagnostica: oc.hipotese_diagnostica || '',
            quadro_clinico: oc.quadro_clinico || '',
            recurso_indicado: oc.recurso_indicado || '',
            conduta_regulacao: oc.conduta_regulacao || '',
            destino_instituicao: oc.destino_instituicao || '',
            destino_uf: oc.destino_uf || '',
            destino_cidade: oc.destino_cidade || '',
        })
        setEditRadio({
            status_ocorrencia: oc.status_ocorrencia || 'PENDENTE',
            codigo_j: oc.codigo_j || '',
            codigo_qta: oc.codigo_qta || '',
            observacao_radio: oc.observacao_radio || '',
        })
        setNovoQuadroClinicoRapido(oc.quadro_clinico || '')
    }

    useEffect(() => {
        if (!ocorrenciaSelecionadaId) {
            idInicializadoRef.current = null
            return
        }
        if (ocorrenciaSelecionada && idInicializadoRef.current !== ocorrenciaSelecionada.id) {
            idInicializadoRef.current = ocorrenciaSelecionada.id
            popularFormulariosModal(ocorrenciaSelecionada)
        } else if (ocorrenciaSelecionada && idInicializadoRef.current === ocorrenciaSelecionada.id) {
            setEditRegulador((prev) =>
                prev
                    ? {
                        ...prev,
                        pacientes_cena: normalizarPacientesVtr(ocorrenciaSelecionada.pacientes_cena),
                        recursos_solicitados: normalizarRecursosSolicitados(
                            ocorrenciaSelecionada.recursos_solicitados
                        ),
                    }
                    : prev
            )
        }
    }, [ocorrenciaSelecionadaId, ocorrenciaSelecionada])

    const empenhosPorOcorrencia = useMemo(() => {
        const mapa = new Map()
        for (const emp of empenhos) {
            const lista = mapa.get(emp.ocorrencia_id) || []
            lista.push(emp)
            mapa.set(emp.ocorrencia_id, lista)
        }
        return mapa
    }, [empenhos])

    const evolucoesDaOcorrencia = useMemo(() => {
        if (!ocorrenciaSelecionadaId) return []
        return evolucoes.filter((e) => e.ocorrencia_id === ocorrenciaSelecionadaId)
    }, [evolucoes, ocorrenciaSelecionadaId])

    const empenhosDaOcorrencia = useMemo(() => {
        if (!ocorrenciaSelecionadaId) return []
        return empenhos.filter((e) => e.ocorrencia_id === ocorrenciaSelecionadaId)
    }, [empenhos, ocorrenciaSelecionadaId])

    const viaturasDisponiveisParaOrfa = useMemo(() => {
        if (!promptOcorrenciaOrfa) return []
        const instAlvo = promptOcorrenciaOrfa.instituicaoId || instituicaoId || null
        const empenhosOcOrfa = empenhos.filter(
            (e) =>
                e.ocorrencia_id === promptOcorrenciaOrfa.ocorrenciaId &&
                !['QTA', 'FINALIZADA', 'CONCLUIDA', 'CANCELADA', 'ENCERRADA'].includes(
                    (e.status_empenho || '').trim().toUpperCase()
                )
        )
        const prefixosJaNaOc = new Set(
            empenhosOcOrfa.map((e) => (e.prefixo || '').trim().toUpperCase())
        )

        return (viaturas || [])
            .filter((v) => !instAlvo || !v.instituicao_id || v.instituicao_id === instAlvo)
            .filter((v) => !prefixosJaNaOc.has((v.prefixo || '').trim().toUpperCase()))
            .sort((a, b) => (a.prefixo || '').localeCompare(b.prefixo || '', 'pt-BR'))
    }, [promptOcorrenciaOrfa, viaturas, empenhos, instituicaoId])

    async function handleEmpenharViaturaSubstitutaNaOrfa() {
        if (!podeEditarRadio || !promptOcorrenciaOrfa || !viaturaSubstitutaOrfa) return
        const prefixoSub = viaturaSubstitutaOrfa.trim().toUpperCase()
        const vtrSub = viaturas.find((v) => (v.prefixo || '').trim().toUpperCase() === prefixoSub)
        if (!vtrSub) return

        const ocOrfaObj = ocorrencias.find((o) => o.id === promptOcorrenciaOrfa.ocorrenciaId) || {
            id: promptOcorrenciaOrfa.ocorrenciaId,
            numero_ocorrencia: promptOcorrenciaOrfa.numeroOcorrencia,
            instituicao_id: promptOcorrenciaOrfa.instituicaoId || instituicaoId || null,
            status_ocorrencia: 'PENDENTE',
            recursos_solicitados: [],
        }

        const empsOcOrfa = empenhos.filter((e) => e.ocorrencia_id === ocOrfaObj.id)

        await executarEmpenharViatura({
            perfil,
            podeEditarRadio,
            ocorrenciaSelecionada: ocOrfaObj,
            empenhosDaOcorrencia: empsOcOrfa,
            todosEmpenhos: empenhos,
            ocorrencias,
            viaturas,
            viaturaParaEmpenhar: prefixoSub,
            setViaturaParaEmpenhar: () => { },
            setEditRadio: () => { },
            setEditRegulador: () => { },
            setOcorrencias,
            setSalvandoSecao,
            setMensagemModal,
            horaAtualHhMm,
            normalizarRecursosSolicitados,
            carregarTudo,
            prefixoOverride: prefixoSub,
        })

        setMensagemModal(
            `Viatura ${prefixoSub} empenhada na ocorrência #${ocOrfaObj.numero_ocorrencia || 'S/N'}.`
        )
        setViaturaSubstitutaOrfa('')
        setPromptOcorrenciaOrfa(null)
    }

    const pacientesDisponiveisRegulador = useMemo(() => {
        const lista = []
        const vistos = new Set()

        const listaCenaAtiva = Array.isArray(editRegulador?.pacientes_cena)
            ? normalizarPacientesVtr(editRegulador.pacientes_cena)
            : pacientesCenaOcorrencia

        for (const pac of listaCenaAtiva) {
            const nomePac = (pac.nome || 'PACIENTE').trim().toUpperCase()
            if (!vistos.has(pac.id)) {
                vistos.add(pac.id)
                lista.push({
                    id: pac.id,
                    nome: nomePac,
                    idade: pac.idade || '',
                    tipo_idade: pac.tipo_idade || '',
                    sexo: pac.sexo || '',
                    cor_start: pac.cor_start || '',
                    destino: pac.destino || '',
                    hipotese_diagnostica: pac.hipotese_diagnostica || '',
                    quadro_clinico: pac.detalhamento || pac.quadro_clinico || '',
                    vtrPrefixo: 'CENA / PRÉ-DESPACHO',
                })
            }
        }

        if (ocorrenciaSelecionada?.nome_paciente) {
            const nomeBase = ocorrenciaSelecionada.nome_paciente.trim().toUpperCase()
            if (!vistos.has('oc-paciente-principal')) {
                vistos.add('oc-paciente-principal')
                lista.push({
                    id: 'oc-paciente-principal',
                    nome: nomeBase,
                    idade: ocorrenciaSelecionada.idade_paciente || '',
                    tipo_idade: ocorrenciaSelecionada.tipo_idade_paciente || '',
                    sexo: ocorrenciaSelecionada.sexo_paciente || '',
                    cor_start: '',
                    destino: '',
                    hipotese_diagnostica: ocorrenciaSelecionada.hipotese_diagnostica || '',
                    quadro_clinico: ocorrenciaSelecionada.quadro_clinico || '',
                    vtrPrefixo: 'TARM',
                })
            }
        }

        for (const emp of empenhosDaOcorrencia || []) {
            const pacs = normalizarPacientesVtr(emp.pacientes_detalhes)
            pacs.forEach((pac, i) => {
                const nomePac = (pac.nome || `PACIENTE #${i + 1}`).toUpperCase()
                if (!vistos.has(pac.id)) {
                    vistos.add(pac.id)
                    lista.push({
                        id: pac.id,
                        nome: nomePac,
                        idade: pac.idade || '',
                        tipo_idade: pac.tipo_idade || '',
                        sexo: pac.sexo || '',
                        cor_start: pac.cor_start || '',
                        destino: pac.destino || '',
                        hipotese_diagnostica: pac.hipotese_diagnostica || '',
                        quadro_clinico: pac.quadro_clinico || '',
                        vtrPrefixo: emp.prefixo || '',
                    })
                }
            })
        }

        return lista
    }, [ocorrenciaSelecionada, empenhosDaOcorrencia, editRegulador?.pacientes_cena, pacientesCenaOcorrencia])

    const contadoresSubAbas = useMemo(() => {
        const counts = {
            RESUMO_GERAL: ocorrencias.length,
            PENDENTE: 0,
            DESPACHADA: 0,
            EM_ANDAMENTO: 0,
            FINALIZADA: 0,
            CANCELADA: 0,
        }
        for (const oc of ocorrencias) {
            const st = (oc.status_ocorrencia || 'PENDENTE').toUpperCase()
            if (counts[st] !== undefined) counts[st] += 1
        }
        return counts
    }, [ocorrencias])

    const opcoesMunicipiosFiltro = useMemo(() => {
        const setMun = new Set()
        for (const oc of ocorrencias) {
            const c = obterCidadePrincipal(oc)
            if (c) setMun.add(c)
        }
        return Array.from(setMun).sort()
    }, [ocorrencias])

    const opcoesViaturasFiltro = useMemo(() => {
        const setVtr = new Set()
        for (const v of viaturas) {
            if (v.prefixo) setVtr.add(v.prefixo.toUpperCase())
        }
        for (const e of empenhos) {
            if (e.prefixo) setVtr.add(e.prefixo.toUpperCase())
        }
        return Array.from(setVtr).sort()
    }, [viaturas, empenhos])

    function alternarChipStatusGeral(statusId) {
        if (statusId === 'TODOS') {
            setChipsStatusGeral([])
            return
        }
        setChipsStatusGeral((prev) =>
            prev.includes(statusId)
                ? prev.filter((item) => item !== statusId)
                : [...prev, statusId]
        )
    }

    const temFiltroAtivo =
        buscaTexto.trim() !== '' ||
        filtroHojeAbertas ||
        filtroDataUnica !== '' ||
        filtroDataInicio !== '' ||
        filtroDataFim !== '' ||
        (subAbaStatus === 'RESUMO_GERAL' && chipsStatusGeral.length > 0) ||
        filtroInstituicoes.length > 0 ||
        filtroPrioridades.length > 0 ||
        filtroNaturezas.length > 0 ||
        filtroMunicipios.length > 0 ||
        filtroViaturas.length > 0 ||
        filtroImv.length > 0

    function limparFiltros() {
        setBuscaTexto('')
        setFiltroHojeAbertas(false)
        setFiltroDataUnica('')
        setFiltroDataInicio('')
        setFiltroDataFim('')
        setChipsStatusGeral([])
        setFiltroInstituicoes([])
        setFiltroPrioridades([])
        setFiltroNaturezas([])
        setFiltroMunicipios([])
        setFiltroViaturas([])
        setFiltroImv([])
    }

    const ocorrenciasFiltradas = useMemo(() => {
        const termo = buscaTexto.trim().toUpperCase()
        const hojeIso = obterDataHojeIsoLocal()

        return ocorrencias.filter((oc) => {
            if (isMaster && filtroInstituicoes.length > 0) {
                if (!oc.instituicao_id || !filtroInstituicoes.includes(oc.instituicao_id)) {
                    return false
                }
            }

            const dataIso = extrairChaveDataIsoOcorrencia(oc)
            const st = (oc.status_ocorrencia || 'PENDENTE').toUpperCase()

            if (filtroHojeAbertas) {
                if (dataIso !== hojeIso || st === 'FINALIZADA' || st === 'CANCELADA') {
                    return false
                }
            }

            if (filtroDataUnica && dataIso !== filtroDataUnica) return false
            if (filtroDataInicio && (!dataIso || dataIso < filtroDataInicio)) return false
            if (filtroDataFim && (!dataIso || dataIso > filtroDataFim)) return false

            if (subAbaStatus !== 'RESUMO_GERAL' && st !== subAbaStatus) return false
            if (
                subAbaStatus === 'RESUMO_GERAL' &&
                chipsStatusGeral.length > 0 &&
                !chipsStatusGeral.includes(st)
            ) {
                return false
            }

            const prio = (oc.prioridade || 'MEDIA').toUpperCase()
            if (filtroPrioridades.length > 0 && !filtroPrioridades.includes(prio)) return false

            const nat = (oc.tipo_atendimento || 'PRIMÁRIO').toUpperCase()
            if (filtroNaturezas.length > 0 && !filtroNaturezas.includes(nat)) return false

            const cidadeOc = obterCidadePrincipal(oc)
            if (filtroMunicipios.length > 0 && !filtroMunicipios.includes(cidadeOc)) return false

            const qtdVit = Math.max(1, parseInt(oc.numero_vitimas, 10) || 1)
            if (filtroImv.length > 0) {
                const bateImv =
                    (filtroImv.includes('IMV_ATIVO') && Boolean(oc.protocolo_imv)) ||
                    (filtroImv.includes('MULTIPLAS_VITIMAS') && qtdVit >= 2)
                if (!bateImv) return false
            }

            const vtrsOc = (empenhosPorOcorrencia.get(oc.id) || []).map((e) =>
                (e.prefixo || '').toUpperCase()
            )
            if (
                filtroViaturas.length > 0 &&
                !filtroViaturas.some((vtrFiltro) => vtrsOc.includes(vtrFiltro))
            ) {
                return false
            }

            if (termo) {
                const enderecoFmt = formatarEnderecoOcorrencia(oc).toUpperCase()
                const nomeInst = (mapaInstituicoes[oc.instituicao_id] || '').toUpperCase()
                const match =
                    (oc.numero_ocorrencia || '').toUpperCase().includes(termo) ||
                    (oc.solicitante_nome || '').toUpperCase().includes(termo) ||
                    (oc.solicitante_telefone || '').toUpperCase().includes(termo) ||
                    (oc.motivo || '').toUpperCase().includes(termo) ||
                    (oc.nome_paciente || '').toUpperCase().includes(termo) ||
                    (oc.quadro_clinico || '').toUpperCase().includes(termo) ||
                    (oc.codigo_j || '').toUpperCase().includes(termo) ||
                    (oc.codigo_qta || '').toUpperCase().includes(termo) ||
                    (oc.coordenadas || '').toUpperCase().includes(termo) ||
                    nomeInst.includes(termo) ||
                    enderecoFmt.includes(termo) ||
                    vtrsOc.some((p) => p.includes(termo))

                if (!match) return false
            }

            return true
        })
    }, [
        ocorrencias,
        isMaster,
        filtroInstituicoes,
        filtroHojeAbertas,
        filtroDataUnica,
        filtroDataInicio,
        filtroDataFim,
        mapaInstituicoes,
        subAbaStatus,
        chipsStatusGeral,
        filtroPrioridades,
        filtroNaturezas,
        filtroMunicipios,
        filtroViaturas,
        filtroImv,
        buscaTexto,
        empenhosPorOcorrencia,
    ])

    const filtrosResumoCentral = useMemo(() => {
        const partes = [`Aba=${subAbaStatus}`]
        if (filtroHojeAbertas) partes.push('HOJE (ABERTAS/EM ANDAMENTO)')
        if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
        if (filtroDataUnica) partes.push(`Data=${filtroDataUnica}`)
        if (filtroDataInicio || filtroDataFim) partes.push(`Período=${filtroDataInicio || 'Início'} a ${filtroDataFim || 'Fim'}`)
        if (subAbaStatus === 'RESUMO_GERAL' && chipsStatusGeral.length > 0) {
            partes.push(`StatusChips=${chipsStatusGeral.join(', ')}`)
        }
        if (filtroInstituicoes.length > 0) {
            const nomes = filtroInstituicoes.map((id) => mapaInstituicoes[id] || id)
            partes.push(`Instituição=${nomes.join(', ')}`)
        }
        if (filtroPrioridades.length > 0) partes.push(`Prioridade=${filtroPrioridades.join(', ')}`)
        if (filtroNaturezas.length > 0) partes.push(`Natureza=${filtroNaturezas.join(', ')}`)
        if (filtroMunicipios.length > 0) partes.push(`Município=${filtroMunicipios.join(', ')}`)
        if (filtroViaturas.length > 0) partes.push(`Viatura=${filtroViaturas.join(', ')}`)
        if (filtroImv.length > 0) partes.push(`IMV=${filtroImv.join(', ')}`)
        return partes.join(' | ')
    }, [
        subAbaStatus,
        filtroHojeAbertas,
        buscaTexto,
        filtroDataUnica,
        filtroDataInicio,
        filtroDataFim,
        chipsStatusGeral,
        filtroInstituicoes,
        mapaInstituicoes,
        filtroPrioridades,
        filtroNaturezas,
        filtroMunicipios,
        filtroViaturas,
        filtroImv,
    ])

    const colunasRelatorioCentral = useMemo(
        () => [
            { chave: 'numero', rotulo: 'Nº Ocorrência' },
            { chave: 'status', rotulo: 'Status' },
            { chave: 'prioridade', rotulo: 'Prioridade' },
            { chave: 'natureza', rotulo: 'Natureza' },
            { chave: 'motivo', rotulo: 'Motivo' },
            { chave: 'municipio', rotulo: 'Município' },
            { chave: 'endereco', rotulo: 'Endereço / Local' },
            { chave: 'vitimas', rotulo: 'Vítimas' },
            { chave: 'viaturas', rotulo: 'Viaturas Empenhadas' },
            { chave: 'codigos', rotulo: 'Códigos J / QTA' },
        ],
        []
    )

    const linhasRelatorioCentral = useMemo(() => {
        return ocorrenciasFiltradas.map((oc) => {
            const vtrsOc = empenhosPorOcorrencia.get(oc.id) || []
            const vtrsFmt =
                vtrsOc.length > 0
                    ? vtrsOc
                        .map((e) => `${e.prefixo} (${String(e.status_empenho || '').toUpperCase()})`)
                        .join('; ')
                    : 'NENHUMA'
            const cods = [oc.codigo_j, oc.codigo_qta].filter(Boolean).join(' • ') || '—'
            return {
                numero: oc.numero_ocorrencia || 'S/N',
                status: (oc.status_ocorrencia || 'PENDENTE').toUpperCase(),
                prioridade: (oc.prioridade || 'MEDIA').toUpperCase(),
                natureza: (oc.tipo_atendimento || 'PRIMÁRIO').toUpperCase(),
                motivo: (oc.motivo || '—').toUpperCase(),
                municipio: obterCidadePrincipal(oc) || '—',
                endereco: formatarEnderecoOcorrencia(oc).toUpperCase(),
                vitimas: String(Math.max(1, parseInt(oc.numero_vitimas, 10) || 1)),
                viaturas: vtrsFmt,
                codigos: cods,
            }
        })
    }, [ocorrenciasFiltradas, empenhosPorOcorrencia])

    async function handleExportarCentral(formato) {
        setMensagemRelatorioCentral('')
        setExportandoFormato(formato)
        try {
            const params = {
                titulo: 'Relatório Interno da Central de Regulação e Despacho',
                subtitulo: 'Ocorrências, empenhos de viaturas e filtros ativos',
                tabelaAuditoria: 'ocorrencias',
                nomeArquivoBase: 'relatorio-central-qth',
                nomeAba: 'Ocorrências',
                colunas: colunasRelatorioCentral,
                linhas: linhasRelatorioCentral,
                filtrosResumo: filtrosResumoCentral,
                perfil,
            }
            if (formato === 'CSV') await exportarRelatorioInternoCsv(params)
            else if (formato === 'EXCEL') await exportarRelatorioInternoExcel(params)
            else if (formato === 'WORD') await exportarRelatorioInternoWord(params)
            else if (formato === 'PDF') await exportarRelatorioInternoPdfImpressao(params)
            setMensagemRelatorioCentral(
                `Relatório ${formato} exportado com ${linhasRelatorioCentral.length} ocorrência(s).`
            )
        } catch (err) {
            setMensagemRelatorioCentral(
                `Falha ao exportar ${formato}: ${err?.message || 'Erro inesperado'}`
            )
        } finally {
            setExportandoFormato('')
        }
    }

    const recursosOrdenadosMiniPainel = useMemo(() => {
        const base =
            isMaster && filtroInstituicoes.length > 0
                ? viaturas.filter((v) => v.instituicao_id && filtroInstituicoes.includes(v.instituicao_id))
                : viaturas

        return [...base]
            .map((v) => {
                const prefixoUpper = (v.prefixo || '').toUpperCase().trim()
                const comApp = isVtrComApp(v)
                const onlineApp = isVtrOnlineApp(v)
                const statusBruto = (v.status || 'DISPONIVEL').toUpperCase().trim()
                const statusEfetivo =
                    comApp && !onlineApp && ['DISPONIVEL', 'QTI BASE QAP'].includes(statusBruto)
                        ? 'OFFLINE'
                        : statusBruto
                const grupo = obterGrupoDisponibilidadeVtr(statusEfetivo)
                return {
                    ...v,
                    prefixoUpper,
                    statusUpper: statusEfetivo,
                    grupo,
                    instituicaoSigla: comApp ? (mapaInstituicoes[v.instituicao_id] || 'EXT') : 'EXT',
                    meta: obterEstiloRecursoMiniPainel(statusEfetivo),
                }
            })
            .sort((a, b) => {
                if (a.grupo !== b.grupo) return a.grupo - b.grupo
                return a.prefixoUpper.localeCompare(b.prefixoUpper, 'pt-BR')
            })
    }, [viaturas, isMaster, filtroInstituicoes, mapaInstituicoes])

    function horaAtualHhMm() {
        const agora = new Date()
        const hh = String(agora.getHours()).padStart(2, '0')
        const mm = String(agora.getMinutes()).padStart(2, '0')
        return `${hh}:${mm}`
    }

    function descartarRascunhoNova() {
        setFormNova(criarFormInicialPerfil(perfil))
        setErroNova('')
        setMostrarFormNova(false)
        try {
            localStorage.removeItem(chaveRascunhoNova)
        } catch {
            // ignora
        }
    }

    async function handleCriarOcorrencia(e) {
        e.preventDefault()
        if (!podeCriarOuEditarTarm) return
        setErroNova('')

        const numeroLimpo = formNova.numero_ocorrencia.trim().toUpperCase()
        if (!numeroLimpo) {
            setErroNova('Informe o número da ocorrência.')
            return
        }

        setCriandoOcorrencia(true)

        const coordsParsed =
            formNova.latitude != null && formNova.longitude != null
                ? { lat: formNova.latitude, lng: formNova.longitude }
                : extrairLatLngDeTexto(formNova.coordenadas) ||
                extrairLatLngDeTexto(formNova.link_localizacao)

        const vitimasQtd = Math.max(1, parseInt(formNova.numero_vitimas, 10) || 1)

        const payload = {
            instituicao_id: instituicaoId,
            numero_ocorrencia: numeroLimpo,
            status_ocorrencia: 'PENDENTE',
            prioridade: formNova.prioridade || 'MEDIA',
            protocolo_imv: false,
            solicitante_nome: formNova.solicitante_nome.trim().toUpperCase(),
            solicitante_telefone: formNova.solicitante_telefone.trim(),
            numero_vitimas: vitimasQtd,
            tipo_atendimento: formNova.tipo_atendimento || 'PRIMÁRIO',
            tipo_local: formNova.tipo_local || 'DOMICÍLIO',
            tipo_via: formNova.tipo_via || 'Urbana',
            coordenadas:
                formNova.coordenadas.trim() ||
                (coordsParsed ? `${coordsParsed.lat}, ${coordsParsed.lng}` : ''),
            latitude: coordsParsed ? coordsParsed.lat : null,
            longitude: coordsParsed ? coordsParsed.lng : null,
            link_localizacao: formNova.link_localizacao.trim(),
            via1: formNova.via1.trim().toUpperCase(),
            via2: formNova.via2.trim().toUpperCase(),
            numero_end: formNova.numero_end.trim().toUpperCase(),
            bairro: formNova.bairro.trim().toUpperCase(),
            ponto_referencia: formNova.ponto_referencia.trim().toUpperCase(),
            estado: (formNova.estado || '').trim().toUpperCase(),
            cidade_urb: formNova.cidade_urb.trim().toUpperCase(),
            rodovia_jurisdicao: formNova.rodovia_jurisdicao.trim().toUpperCase(),
            rodovia_codigo: formNova.rodovia_codigo.trim().toUpperCase(),
            rodovia_km: formNova.rodovia_km.trim(),
            rodovia_uf: (formNova.rodovia_uf || '').trim().toUpperCase(),
            rodovia_cidade: formNova.rodovia_cidade.trim().toUpperCase(),
            origem_instituicao: formNova.origem_instituicao.trim().toUpperCase(),
            origem_rua: formNova.origem_rua.trim().toUpperCase(),
            origem_numero: formNova.origem_numero.trim().toUpperCase(),
            origem_bairro: formNova.origem_bairro.trim().toUpperCase(),
            origem_uf: (formNova.origem_uf || '').trim().toUpperCase(),
            origem_cidade: formNova.origem_cidade.trim().toUpperCase(),
            destino_instituicao: formNova.destino_instituicao.trim().toUpperCase(),
            destino_rua: formNova.destino_rua.trim().toUpperCase(),
            destino_numero: formNova.destino_numero.trim().toUpperCase(),
            destino_bairro: formNova.destino_bairro.trim().toUpperCase(),
            destino_uf: (formNova.destino_uf || '').trim().toUpperCase(),
            destino_cidade: formNova.destino_cidade.trim().toUpperCase(),
            motivo: formNova.motivo.trim().toUpperCase(),
            criado_por: perfil?.id || null,
            criado_por_nome: (perfil?.nome_completo || '').toUpperCase(),
        }

        const { data, error } = await supabase.from('ocorrencias').insert(payload).select().single()

        if (error || !data) {
            setErroNova(`Erro ao criar ocorrência: ${error?.message || 'Verifique os dados.'}`)
        } else {
            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencias',
                registroId: data.id,
                acao: 'CRIACAO',
                campo: 'OCORRENCIA',
                valorNovo: `Nº ${numeroLimpo} • ${vitimasQtd} VÍTIMA(S) • ${payload.tipo_atendimento} • MOTIVO: ${payload.motivo}`,
            })
            if (!resAud.ok) {
                setErroNova('Ocorrência criada, mas houve falha ao gravar auditoria.')
            }
            setFormNova(criarFormInicialPerfil(perfil))
            setMostrarFormNova(false)
            try {
                localStorage.removeItem(chaveRascunhoNova)
            } catch {
                // ignora
            }
            setSubAbaStatus('PENDENTE')
            setChipsStatusGeral([])
            await carregarTudo({ silencioso: true })
        }

        setCriandoOcorrencia(false)
    }

    function abrirOcorrencia(oc, abaInicial = 'RESUMO') {
        setMensagemModal('')
        setNovaEvolucaoTexto('')
        setViaturaParaEmpenhar('')
        idInicializadoRef.current = oc.id
        popularFormulariosModal(oc)
        setOcorrenciaSelecionadaId(oc.id)
        setAbaInterna(abaInicial)
    }

    function fecharModalOcorrencia() {
        idInicializadoRef.current = null
        setOcorrenciaSelecionadaId(null)
        setEditTarm(null)
        setEditRegulador(null)
        setEditRadio(null)
        setMensagemModal('')
        try {
            localStorage.removeItem(chaveModalAberto)
        } catch {
            // ignora
        }
    }

    async function handleSalvarTarm() {
        if (!podeCriarOuEditarTarm || !ocorrenciaSelecionada || !editTarm || salvandoSecao) return
        setSalvandoSecao(true)
        setMensagemModal('')

        try {
            const coordsParsed =
                editTarm.latitude != null && editTarm.longitude != null
                    ? { lat: editTarm.latitude, lng: editTarm.longitude }
                    : extrairLatLngDeTexto(editTarm.coordenadas) ||
                    extrairLatLngDeTexto(editTarm.link_localizacao)

            const payload = {
                numero_ocorrencia: (editTarm.numero_ocorrencia || '').trim().toUpperCase(),
                prioridade: editTarm.prioridade || 'MEDIA',
                solicitante_nome: (editTarm.solicitante_nome || '').trim().toUpperCase(),
                solicitante_telefone: (editTarm.solicitante_telefone || '').trim(),
                numero_vitimas: Math.max(1, parseInt(editTarm.numero_vitimas, 10) || 1),
                tipo_atendimento: editTarm.tipo_atendimento || 'PRIMÁRIO',
                tipo_local: editTarm.tipo_local || 'DOMICÍLIO',
                tipo_via: editTarm.tipo_via || 'Urbana',
                coordenadas:
                    (editTarm.coordenadas || '').trim() ||
                    (coordsParsed ? `${coordsParsed.lat}, ${coordsParsed.lng}` : ''),
                latitude: coordsParsed ? coordsParsed.lat : null,
                longitude: coordsParsed ? coordsParsed.lng : null,
                link_localizacao: (editTarm.link_localizacao || '').trim(),
                via1: (editTarm.via1 || '').trim().toUpperCase(),
                via2: (editTarm.via2 || '').trim().toUpperCase(),
                numero_end: (editTarm.numero_end || '').trim().toUpperCase(),
                bairro: (editTarm.bairro || '').trim().toUpperCase(),
                ponto_referencia: (editTarm.ponto_referencia || '').trim().toUpperCase(),
                estado: (editTarm.estado || '').trim().toUpperCase(),
                cidade_urb: (editTarm.cidade_urb || '').trim().toUpperCase(),
                rodovia_jurisdicao: (editTarm.rodovia_jurisdicao || '').trim().toUpperCase(),
                rodovia_codigo: (editTarm.rodovia_codigo || '').trim().toUpperCase(),
                rodovia_km: (editTarm.rodovia_km || '').trim(),
                rodovia_uf: (editTarm.rodovia_uf || '').trim().toUpperCase(),
                rodovia_cidade: (editTarm.rodovia_cidade || '').trim().toUpperCase(),
                origem_instituicao: (editTarm.origem_instituicao || '').trim().toUpperCase(),
                origem_rua: (editTarm.origem_rua || '').trim().toUpperCase(),
                origem_numero: (editTarm.origem_numero || '').trim().toUpperCase(),
                origem_bairro: (editTarm.origem_bairro || '').trim().toUpperCase(),
                origem_uf: (editTarm.origem_uf || '').trim().toUpperCase(),
                origem_cidade: (editTarm.origem_cidade || '').trim().toUpperCase(),
                destino_instituicao: (editTarm.destino_instituicao || '').trim().toUpperCase(),
                destino_rua: (editTarm.destino_rua || '').trim().toUpperCase(),
                destino_numero: (editTarm.destino_numero || '').trim().toUpperCase(),
                destino_bairro: (editTarm.destino_bairro || '').trim().toUpperCase(),
                destino_uf: (editTarm.destino_uf || '').trim().toUpperCase(),
                destino_cidade: (editTarm.destino_cidade || '').trim().toUpperCase(),
                motivo: (editTarm.motivo || '').trim().toUpperCase(),
                nome_paciente: (editTarm.nome_paciente || '').trim().toUpperCase(),
                idade_paciente: (editTarm.idade_paciente || '').trim(),
                tipo_idade_paciente: editTarm.tipo_idade_paciente || '',
                sexo_paciente: editTarm.sexo_paciente || '',
                atualizado_em: new Date().toISOString(),
            }

            const { error } = await supabase
                .from('ocorrencias')
                .update(payload)
                .eq('id', ocorrenciaSelecionada.id)

            if (error) {
                setMensagemModal(`Erro ao salvar dados TARM: ${error.message}`)
            } else {
                const resAud = await registrarAlteracoesEmLote({
                    perfil,
                    tabela: 'ocorrencias',
                    registroId: ocorrenciaSelecionada.id,
                    anterior: ocorrenciaSelecionada,
                    novo: payload,
                    campos: [
                        'numero_ocorrencia',
                        'prioridade',
                        'solicitante_nome',
                        'solicitante_telefone',
                        'numero_vitimas',
                        'tipo_atendimento',
                        'coordenadas',
                        'link_localizacao',
                        'motivo',
                        'nome_paciente',
                        'recursos_solicitados'
                    ],
                })
                if (!resAud.ok) {
                    setMensagemModal('Dados TARM salvos, mas houve falha parcial na gravação da auditoria.')
                } else {
                    setMensagemModal('Dados da aba TARM salvos com sucesso.')
                }
                await carregarTudo({ silencioso: true })
            }
        } finally {
            setSalvandoSecao(false)
        }
    }

    async function persistirPacientesCenaNoBanco(novaListaPacientes, novaListaRecursos = null, msgSucesso = '') {
        if (!ocorrenciaSelecionada) return
        setSalvandoSecao(true)
        setMensagemModal('')

        const pacientesPreservados = normalizarPacientesVtr(novaListaPacientes)
        const recursosParaSalvar =
            novaListaRecursos !== null
                ? normalizarRecursosSolicitados(novaListaRecursos)
                : normalizarRecursosSolicitados(
                    editRegulador?.recursos_solicitados ?? ocorrenciaSelecionada.recursos_solicitados
                )

        const espelhoPreenchido = montarPayloadRegulacaoPreenchida(
            ocorrenciaSelecionada,
            null,
            pacientesPreservados
        )

        try {
            const { error } = await supabase
                .from('ocorrencias')
                .update({
                    ...espelhoPreenchido,
                    pacientes_cena: pacientesPreservados,
                    recursos_solicitados: recursosParaSalvar,
                    atualizado_em: new Date().toISOString(),
                })
                .eq('id', ocorrenciaSelecionada.id)

            if (error) {
                setMensagemModal(`Erro ao sincronizar em tempo real: ${error.message}`)
            } else {
                setEditRegulador((prev) =>
                    prev
                        ? {
                            ...prev,
                            pacientes_cena: pacientesPreservados,
                            recursos_solicitados: recursosParaSalvar,
                        }
                        : prev
                )
                setOcorrencias((prev) =>
                    prev.map((o) =>
                        o.id === ocorrenciaSelecionada.id
                            ? {
                                ...o,
                                ...espelhoPreenchido,
                                pacientes_cena: pacientesPreservados,
                                recursos_solicitados: recursosParaSalvar,
                            }
                            : o
                    )
                )
                if (msgSucesso) setMensagemModal(msgSucesso)
                await carregarTudo({ silencioso: true })
            }
        } catch (err) {
            setMensagemModal(`Erro inesperado ao salvar paciente da cena: ${err?.message || 'Falha de rede.'}`)
        } finally {
            setSalvandoSecao(false)
        }
    }

    async function handleEnviarRecursosImediato(novaListaRecursos, msgSucesso = '') {
        if (!ocorrenciaSelecionada) return
        const pacsAtuais = normalizarPacientesVtr(
            editRegulador?.pacientes_cena ?? ocorrenciaSelecionada.pacientes_cena
        )
        await persistirPacientesCenaNoBanco(pacsAtuais, novaListaRecursos, msgSucesso)
    }

    async function handleSalvarRegulador() {
        if (!podeEditarRegulador || !ocorrenciaSelecionada || !editRegulador || salvandoSecao) return
        setSalvandoSecao(true)
        setMensagemModal('')

        try {
            const ativandoAgora =
                Boolean(editRegulador.protocolo_imv) && !Boolean(ocorrenciaSelecionada.protocolo_imv)

            const pacsCenaAtual = normalizarPacientesVtr(editRegulador.pacientes_cena)
            const recursosConsolidados = consolidarRecursosPendentesDaCena(
                editRegulador.recursos_solicitados,
                pacsCenaAtual
            )
            const espelhoPreenchido = montarPayloadRegulacaoPreenchida(
                ocorrenciaSelecionada,
                editRegulador,
                pacsCenaAtual
            )

            const payloadBase = {
                ...espelhoPreenchido,
                prioridade: editRegulador.prioridade || 'MEDIA',
                protocolo_imv: Boolean(editRegulador.protocolo_imv),
                imv_ativado_por: editRegulador.protocolo_imv
                    ? ocorrenciaSelecionada.imv_ativado_por ||
                    (perfil?.nome_completo || '').toUpperCase()
                    : '',
                imv_ativado_em: editRegulador.protocolo_imv
                    ? ocorrenciaSelecionada.imv_ativado_em || new Date().toISOString()
                    : null,
                numero_vitimas: Math.max(1, parseInt(editRegulador.numero_vitimas, 10) || 1),
                vitimas_meios_proprios: Math.max(
                    0,
                    parseInt(editRegulador.vitimas_meios_proprios, 10) || 0
                ),
                vitimas_terceiros: Math.max(0, parseInt(editRegulador.vitimas_terceiros, 10) || 0),
                vitimas_obito_local: Math.max(
                    0,
                    parseInt(editRegulador.vitimas_obito_local, 10) || 0
                ),
                classificacao_risco: editRegulador.classificacao_risco || '',
                hipotese_diagnostica: (editRegulador.hipotese_diagnostica || '').trim().toUpperCase(),
                quadro_clinico: (editRegulador.quadro_clinico || '').trim(),
                recurso_indicado: (editRegulador.recurso_indicado || '').trim().toUpperCase(),
                conduta_regulacao: (editRegulador.conduta_regulacao || '').trim(),
                destino_instituicao:
                    editRegulador.destino_instituicao !== undefined
                        ? (editRegulador.destino_instituicao || '').trim().toUpperCase()
                        : ocorrenciaSelecionada.destino_instituicao || '',
                destino_uf:
                    editRegulador.destino_uf !== undefined
                        ? (editRegulador.destino_uf || '').trim().toUpperCase()
                        : ocorrenciaSelecionada.destino_uf || '',
                destino_cidade:
                    editRegulador.destino_cidade !== undefined
                        ? (editRegulador.destino_cidade || '').trim().toUpperCase()
                        : ocorrenciaSelecionada.destino_cidade || '',
                atualizado_em: new Date().toISOString(),
                recursos_solicitados: recursosConsolidados,
                pacientes_cena: pacsCenaAtual,
            }

            const { error } = await supabase
                .from('ocorrencias')
                .update(payloadBase)
                .eq('id', ocorrenciaSelecionada.id)

            if (error) {
                setMensagemModal(`Erro ao salvar regulação: ${error.message}`)
            } else {
                const resAud = await registrarAlteracoesEmLote({
                    perfil,
                    tabela: 'ocorrencias',
                    registroId: ocorrenciaSelecionada.id,
                    anterior: ocorrenciaSelecionada,
                    novo: payloadBase,
                    campos: [
                        'prioridade',
                        'protocolo_imv',
                        'numero_vitimas',
                        'vitimas_meios_proprios',
                        'vitimas_terceiros',
                        'vitimas_obito_local',
                        'classificacao_risco',
                        'hipotese_diagnostica',
                        'quadro_clinico',
                        'recurso_indicado',
                        'conduta_regulacao',
                    ],
                })
                if (!resAud.ok) {
                    setMensagemModal('Registro médico salvo, mas houve falha parcial na auditoria.')
                } else {
                    setMensagemModal(
                        ativandoAgora
                            ? 'PROTOCOLO IMV ATIVADO pelo Médico Regulador, pendências consolidadas e dados salvos.'
                            : 'Registro médico salvo e pendências de recursos verificadas/enviadas.'
                    )
                }
                setEditRegulador((prev) =>
                    prev
                        ? {
                            ...prev,
                            pacientes_cena: pacsCenaAtual,
                            recursos_solicitados: recursosConsolidados,
                        }
                        : prev
                )
                await carregarTudo({ silencioso: true })
            }
        } finally {
            setSalvandoSecao(false)
        }
    }

    async function handleAdicionarPacienteCena() {
        if (!podeEditarClinicaPaciente || !ocorrenciaSelecionada || !editRegulador) return
        const listaAtual = normalizarPacientesVtr(editRegulador.pacientes_cena)
        const recursoIndicado = (novoPacienteCena.recurso_indicado || '').trim().toUpperCase()
        const hipoteseDiagnostica = (novoPacienteCena.hipotese_diagnostica || '').trim().toUpperCase()
        const destinoTexto = (novoPacienteCena.destino || '').trim().toUpperCase()
        const detalhamentoTexto = (novoPacienteCena.detalhamento || novoPacienteCena.quadro_clinico || '').trim()

        const novoPac = {
            id: `pac-cena-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            nome: (novoPacienteCena.nome || `PACIENTE ${listaAtual.length + 1}`).trim().toUpperCase(),
            idade: (novoPacienteCena.idade || '').trim(),
            tipo_idade: novoPacienteCena.tipo_idade || '',
            sexo: novoPacienteCena.sexo || '',
            cor_start: novoPacienteCena.cor_start || '',
            destino: destinoTexto,
            hipotese_diagnostica: hipoteseDiagnostica,
            recurso_indicado: recursoIndicado,
            detalhamento: detalhamentoTexto,
            quadro_clinico: detalhamentoTexto,
            evolucoes: [],
        }

        const novaLista = [...listaAtual, novoPac]
        const novaListaRecursos = recursoIndicado
            ? anexarOuConsolidarRecursoParaPaciente(
                editRegulador.recursos_solicitados,
                novoPac,
                recursoIndicado
            )
            : editRegulador.recursos_solicitados

        setNovoPacienteCena({
            nome: '',
            idade: '',
            tipo_idade: '',
            sexo: '',
            cor_start: '',
            destino: '',
            hipotese_diagnostica: '',
            detalhamento: '',
            recurso_indicado: '',
            quadro_clinico: '',
        })

        await persistirPacientesCenaNoBanco(
            novaLista,
            novaListaRecursos,
            recursoIndicado
                ? `Paciente ${novoPac.nome} registrado e recurso (${recursoIndicado}) enviado imediatamente ao Rádio Operador.`
                : `Paciente ${novoPac.nome} registrado na cena e sincronizado em tempo real.`
        )
    }

    async function handleAtualizarPacienteCenaLocal(pacienteId, patch) {
        if (!podeEditarClinicaPaciente || !ocorrenciaSelecionada || !editRegulador) return
        const listaAtual = normalizarPacientesVtr(editRegulador.pacientes_cena)
        let pacAtualizado = null
        const dadosPatchBase = typeof patch === 'function' ? null : patch

        const novaLista = listaAtual.map((p) => {
            if (p.id !== pacienteId) return p
            const dadosPatch = typeof patch === 'function' ? patch(p) : patch
            const proximo = normalizarPacientesVtr([{ ...p, ...dadosPatch }])[0]
            pacAtualizado = proximo
            return proximo
        })

        let novaListaRecursos = editRegulador.recursos_solicitados
        const mudouRecurso =
            pacAtualizado &&
            (dadosPatchBase
                ? 'recurso_indicado' in dadosPatchBase
                : true)

        if (mudouRecurso && pacAtualizado) {
            novaListaRecursos = anexarOuConsolidarRecursoParaPaciente(
                editRegulador.recursos_solicitados,
                pacAtualizado,
                pacAtualizado.recurso_indicado
            )
        }

        await persistirPacientesCenaNoBanco(novaLista, novaListaRecursos)
    }

    async function handleRemoverSolicitacaoDespacho(reqItem) {
        if (!podeEditarRadio || !ocorrenciaSelecionada || !reqItem) return
        const listaAtual = normalizarRecursosSolicitados(ocorrenciaSelecionada.recursos_solicitados)
        const alvo = listaAtual.find((r) => r.id === reqItem.id) || reqItem
        const vinculosProprios = Array.isArray(alvo.recursos_empenhados_vinculados)
            ? alvo.recursos_empenhados_vinculados
            : []
        if (vinculosProprios.length === 0) return

        const novaLista = listaAtual.filter((r) => r.id !== alvo.id)
        setSalvandoSecao(true)
        setMensagemModal('')

        try {
            const { error } = await supabase
                .from('ocorrencias')
                .update({
                    recursos_solicitados: novaLista,
                    atualizado_em: new Date().toISOString(),
                })
                .eq('id', ocorrenciaSelecionada.id)

            if (error) {
                setMensagemModal(`Erro ao remover solicitação: ${error.message}`)
            } else {
                setEditRegulador((prev) =>
                    prev ? { ...prev, recursos_solicitados: novaLista } : prev
                )
                setOcorrencias((prev) =>
                    prev.map((o) =>
                        o.id === ocorrenciaSelecionada.id
                            ? { ...o, recursos_solicitados: novaLista }
                            : o
                    )
                )
                setMensagemModal(`Solicitação (${alvo.quantidade}x ${alvo.recurso}) removida.`)
                await carregarTudo({ silencioso: true })
            }
        } finally {
            setSalvandoSecao(false)
        }
    }

    async function handleRemoverPacienteCena(pacienteId) {
        if (!podeEditarClinicaPaciente || !ocorrenciaSelecionada || !editRegulador) return
        const listaAtual = normalizarPacientesVtr(editRegulador.pacientes_cena)
        const novaLista = listaAtual.filter((p) => p.id !== pacienteId)
        const recursosSemPaciente = normalizarRecursosSolicitados(editRegulador.recursos_solicitados).filter(
            (r) => r.atendido || (r.paciente_id || '') !== pacienteId
        )

        await persistirPacientesCenaNoBanco(
            novaLista,
            recursosSemPaciente,
            'Paciente removido da cena e sincronizado em tempo real.'
        )
    }

    async function handleAdicionarPacienteNaVtr(emp) {
        if (!podeEditarClinicaPaciente) return
        const draftNovo = novoPacientePorVtr[emp.id] || {
            nome: '',
            idade: '',
            tipo_idade: '',
            sexo: '',
            cor_start: '',
            destino: '',
            quadro_clinico: '',
        }

        const pacientesAtuais = normalizarPacientesVtr(
            rascunhosVtr[emp.id]?.pacientes_detalhes ?? emp.pacientes_detalhes
        )
        const novoPac = {
            id: `pac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            nome: (draftNovo.nome || `PACIENTE ${pacientesAtuais.length + 1}`).trim().toUpperCase(),
            idade: (draftNovo.idade || '').trim(),
            tipo_idade: draftNovo.tipo_idade || '',
            sexo: draftNovo.sexo || '',
            cor_start: draftNovo.cor_start || '',
            destino: (draftNovo.destino || '').trim().toUpperCase(),
            quadro_clinico: (draftNovo.quadro_clinico || '').trim(),
            evolucoes: [],
        }

        const novaLista = [...pacientesAtuais, novoPac]
        atualizarDraftVtr(emp.id, emp, { pacientes_detalhes: novaLista })

        setSalvandoSecao(true)
        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update({
                pacientes_detalhes: novaLista,
                atualizado_em: new Date().toISOString(),
            })
            .eq('id', emp.id)

        if (!error) {
            await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: emp.id,
                acao: 'CRIACAO',
                campo: `PACIENTE_VTR_${emp.prefixo}`,
                valorNovo: `${novoPac.nome}${novoPac.cor_start ? ` (${novoPac.cor_start})` : ''}`,
            })
            setNovoPacientePorVtr((prev) => ({
                ...prev,
                [emp.id]: {
                    nome: '',
                    idade: '',
                    tipo_idade: '',
                    sexo: '',
                    cor_start: '',
                    destino: '',
                    quadro_clinico: '',
                },
            }))
            setMensagemModal(`Paciente ${novoPac.nome} adicionado ao prontuário da ${emp.prefixo}.`)
            await carregarTudo({ silencioso: true })
        }
        setSalvandoSecao(false)
    }

    function handleAtualizarCampoPacienteLocal(emp, pacienteId, patch) {
        const listaAtual = normalizarPacientesVtr(
            rascunhosVtr[emp.id]?.pacientes_detalhes ?? emp.pacientes_detalhes
        )
        const novaLista = listaAtual.map((p) =>
            p.id === pacienteId
                ? { ...p, ...(typeof patch === 'function' ? patch(p) : patch) }
                : p
        )
        atualizarDraftVtr(emp.id, emp, { pacientes_detalhes: novaLista })
    }

    async function handleSalvarPacienteNaVtr(emp, pacienteId) {
        if (!podeEditarClinicaPaciente) return
        const listaAtual = normalizarPacientesVtr(
            rascunhosVtr[emp.id]?.pacientes_detalhes ?? emp.pacientes_detalhes
        )
        const pacAlvo = listaAtual.find((p) => p.id === pacienteId)
        if (!pacAlvo) return

        const textoEvo = (novaEvolucaoPorPaciente[pacienteId] || '').trim()
        const listaComEvo = textoEvo
            ? listaAtual.map((p) =>
                p.id === pacienteId
                    ? {
                        ...p,
                        evolucoes: [
                            {
                                id: `evo-${Date.now()}`,
                                texto: textoEvo,
                                autor_nome: (perfil?.nome_completo || '').toUpperCase(),
                                autor_cargo: cargo,
                                criado_em: new Date().toISOString(),
                            },
                            ...(p.evolucoes || []),
                        ],
                    }
                    : p
            )
            : listaAtual

        setSalvandoSecao(true)
        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update({
                pacientes_detalhes: listaComEvo,
                atualizado_em: new Date().toISOString(),
            })
            .eq('id', emp.id)

        if (!error) {
            atualizarDraftVtr(emp.id, emp, { pacientes_detalhes: listaComEvo })
            if (textoEvo) {
                setNovaEvolucaoPorPaciente((prev) => ({ ...prev, [pacienteId]: '' }))
            }
            await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_viaturas',
                registroId: emp.id,
                acao: 'EDICAO',
                campo: `PRONTUARIO_PACIENTE_${emp.prefixo}`,
                valorNovo: `${pacAlvo.nome}${pacAlvo.cor_start ? ` (${pacAlvo.cor_start})` : ''}${textoEvo ? ` • EVO: ${textoEvo}` : ''}`,
            })
            setMensagemModal(`Prontuário de ${pacAlvo.nome} na ${emp.prefixo} salvo.`)
            await carregarTudo({ silencioso: true })
        }
        setSalvandoSecao(false)
    }

    async function handleRemoverPacienteNaVtr(emp, pacienteId) {
        if (!podeEditarClinicaPaciente) return
        const listaAtual = normalizarPacientesVtr(
            rascunhosVtr[emp.id]?.pacientes_detalhes ?? emp.pacientes_detalhes
        )
        const novaLista = listaAtual.filter((p) => p.id !== pacienteId)

        setSalvandoSecao(true)
        const { error } = await supabase
            .from('ocorrencia_viaturas')
            .update({
                pacientes_detalhes: novaLista,
                atualizado_em: new Date().toISOString(),
            })
            .eq('id', emp.id)

        if (!error) {
            atualizarDraftVtr(emp.id, emp, { pacientes_detalhes: novaLista })
            setMensagemModal(`Ficha do paciente removida da ${emp.prefixo}.`)
            await carregarTudo({ silencioso: true })
        }
        setSalvandoSecao(false)
    }

    async function handleAlterarCorVtr(emp, corId, delta) {
        return executarAlterarCorVtr({
            perfil,
            podeEditarRadio,
            podeEditarRegulador,
            emp,
            corId,
            delta,
            setSalvandoSecao,
            setMensagemModal,
            carregarTudo,
        })
    }

    function renderPainelBalancoVitimas(oc, empenhosDaOc, { permitirEditarVtr = false } = {}) {
        return renderizarPainelBalancoVitimas(oc, empenhosDaOc, {
            permitirEditarVtr,
            salvandoSecao,
            onAlterarCorVtr: (emp, corId, delta) => handleAlterarCorVtr(emp, corId, delta),
        })
    }

    async function handleAlternarApoioImediato(tipoApoio) {
        if (!podeEditarRegulador || !ocorrenciaSelecionada) return
        setSalvandoSecao(true)
        setMensagemModal('')

        const atualPolicia = Boolean(
            editRegulador?.apoio_policia ?? ocorrenciaSelecionada.apoio_policia
        )
        const atualCobom = Boolean(
            editRegulador?.apoio_cobom_resgate ?? ocorrenciaSelecionada.apoio_cobom_resgate
        )

        const proximoPolicia = tipoApoio === 'POLICIA' ? !atualPolicia : atualPolicia
        const proximoCobom = tipoApoio === 'COBOM_RESGATE' ? !atualCobom : atualCobom

        const payloadApoio = {
            apoio_policia: proximoPolicia,
            apoio_cobom_resgate: proximoCobom,
            atualizado_em: new Date().toISOString(),
        }

        const { error } = await supabase
            .from('ocorrencias')
            .update(payloadApoio)
            .eq('id', ocorrenciaSelecionada.id)

        if (error) {
            setMensagemModal(`Erro ao enviar aviso de apoio ao Rádio: ${error.message}`)
        } else {
            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencias',
                registroId: ocorrenciaSelecionada.id,
                acao: 'EDICAO',
                campo: tipoApoio === 'POLICIA' ? 'APOIO_POLICIA' : 'APOIO_COBOM_RESGATE',
                valorNovo:
                    tipoApoio === 'POLICIA'
                        ? proximoPolicia
                            ? 'SOLICITADO AO RÁDIO OPERADOR'
                            : 'CANCELADO'
                        : proximoCobom
                            ? 'SOLICITADO AO RÁDIO OPERADOR'
                            : 'CANCELADO',
            })
            if (!resAud.ok) {
                setMensagemModal('Aviso de apoio salvo, mas houve falha ao gravar auditoria.')
            }

            setEditRegulador((prev) =>
                prev
                    ? {
                        ...prev,
                        apoio_policia: proximoPolicia,
                        apoio_cobom_resgate: proximoCobom,
                    }
                    : prev
            )

            const nomeApoio = tipoApoio === 'POLICIA' ? 'APOIO POLÍCIA' : 'APOIO COBOM / RESGATE'
            const ativoApoio = tipoApoio === 'POLICIA' ? proximoPolicia : proximoCobom
            setMensagemModal(
                ativoApoio
                    ? `Aviso de ${nomeApoio} enviado imediatamente ao Rádio Operador.`
                    : `Aviso de ${nomeApoio} desativado.`
            )
            await carregarTudo({ silencioso: true })
        }

        setSalvandoSecao(false)
    }

    async function handleAdicionarEvolucao(e) {
        e.preventDefault()
        if (!podeEditarRegulador || !ocorrenciaSelecionada) return

        const textoLimpo = novaEvolucaoTexto.trim()
        const quadroAtualizado = novoQuadroClinicoRapido.trim()

        if (!textoLimpo && !quadroAtualizado) return

        setSalvandoSecao(true)
        setMensagemModal('')

        if (quadroAtualizado !== (ocorrenciaSelecionada.quadro_clinico || '').trim()) {
            await supabase
                .from('ocorrencias')
                .update({
                    quadro_clinico: quadroAtualizado,
                    atualizado_em: new Date().toISOString(),
                })
                .eq('id', ocorrenciaSelecionada.id)
        }

        const { data: evoCriada, error } = await supabase
            .from('ocorrencia_evolucoes')
            .insert({
                ocorrencia_id: ocorrenciaSelecionada.id,
                origem_aba: 'REGULADOR',
                quadro_clinico: quadroAtualizado,
                evolucao_texto: textoLimpo || 'Atualização de quadro clínico.',
                autor_id: perfil?.id || null,
                autor_nome: (perfil?.nome_completo || '').toUpperCase(),
                autor_cargo: cargo,
            })
            .select()
            .single()

        if (error) {
            setMensagemModal(`Erro ao registrar evolução: ${error.message}`)
        } else {
            const resAud = await registrarAuditoria({
                perfil,
                tabela: 'ocorrencia_evolucoes',
                registroId: evoCriada?.id || ocorrenciaSelecionada.id,
                acao: 'CRIACAO',
                campo: 'EVOLUCAO_MEDICA',
                valorNovo: textoLimpo || quadroAtualizado,
            })
            if (!resAud.ok) {
                setMensagemModal('Evolução registrada, mas houve falha ao gravar auditoria.')
            }
            setNovaEvolucaoTexto('')
            setMensagemModal('Evolução e quadro clínico adicionados ao prontuário da ocorrência.')
            await carregarTudo({ silencioso: true })
        }

        setSalvandoSecao(false)
    }

    async function handleEmpenharViatura(prefixoOverride = null, solicitacaoContexto = null, motivoReempenho = '') {
        let ocorrenciaPreparada = ocorrenciaSelecionada
        if (ocorrenciaSelecionada?.id && editRegulador) {
            const pacsCenaAtual = normalizarPacientesVtr(editRegulador.pacientes_cena)
            const recursosConsolidados = consolidarRecursosPendentesDaCena(
                editRegulador.recursos_solicitados,
                pacsCenaAtual
            )
            const updatesPendentes = montarPayloadRegulacaoPreenchida(
                ocorrenciaSelecionada,
                editRegulador,
                pacsCenaAtual
            )
            if (JSON.stringify(recursosConsolidados) !== JSON.stringify(ocorrenciaSelecionada.recursos_solicitados || [])) {
                updatesPendentes.recursos_solicitados = recursosConsolidados
            }

            const chavesAlteradas = Object.keys(updatesPendentes).filter(
                (k) => JSON.stringify(updatesPendentes[k]) !== JSON.stringify(ocorrenciaSelecionada[k])
            )

            if (chavesAlteradas.length > 0) {
                const payloadSync = {
                    ...updatesPendentes,
                    atualizado_em: new Date().toISOString(),
                }
                const { data: ocSincronizada } = await supabase
                    .from('ocorrencias')
                    .update(payloadSync)
                    .eq('id', ocorrenciaSelecionada.id)
                    .select()
                    .single()

                ocorrenciaPreparada = ocSincronizada || { ...ocorrenciaSelecionada, ...payloadSync }
                setOcorrencias((prev) =>
                    prev.map((o) => (o.id === ocorrenciaSelecionada.id ? ocorrenciaPreparada : o))
                )
            }
        }

        return executarEmpenharViatura({
            perfil,
            podeEditarRadio,
            ocorrenciaSelecionada: ocorrenciaPreparada,
            empenhosDaOcorrencia,
            todosEmpenhos: empenhos,
            ocorrencias,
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
            prefixoOverride,
            solicitacaoContexto,
            motivoReempenho,
            onEmpenhoConcluido: ({ ocorrenciaAnterior }) => {
                const empenhoAnteriorObj = ocorrenciaAnterior?.empenhoAnteriorId
                    ? empenhos.find((e) => e.id === ocorrenciaAnterior.empenhoAnteriorId)
                    : null
                const statusAnt = String(empenhoAnteriorObj?.status_empenho || '').trim().toUpperCase()
                const estavaEmQta =
                    Boolean(empenhoAnteriorObj?.em_qta_orfao) ||
                    statusAnt === 'QTA' ||
                    statusAnt.includes('[QTA]')

                if (ocorrenciaAnterior?.ocorrenciaId && !estavaEmQta) {
                    setViaturaSubstitutaOrfa('')
                    setPromptOcorrenciaOrfa(ocorrenciaAnterior)
                }
            },
        })
    }

    async function handleAtualizarStatusEmpenho(emp, novoStatusEmpenho) {
        return executarAtualizarStatusEmpenho({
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
        })
    }

    function alterarHorarioEStatusVtr(emp, chaveHorario, novoValor) {
        return executarAlterarHorarioEStatusVtr({
            emp,
            chaveHorario,
            novoValor,
            obterDraftVtr,
            atualizarDraftVtr,
        })
    }

    async function handleSalvarHorariosVtr(emp) {
        return executarSalvarHorariosVtr({
            perfil,
            podeEditarRadio,
            emp,
            obterDraftVtr,
            setSalvandoSecao,
            setMensagemModal,
            carregarTudo,
        })
    }

    async function handleDesvincularEmpenho(emp) {
        return executarDesvincularEmpenho({
            perfil,
            podeEditarRadio,
            ocorrenciaSelecionada,
            emp,
            setEditRegulador,
            setOcorrencias,
            setSalvandoSecao,
            setMensagemModal,
            horaAtualHhMm,
            normalizarRecursosSolicitados,
            carregarTudo,
        })
    }

    async function handleSolicitarRemanejamento(empOrigem, ocorrenciaDestino, solicitacaoDestino = null, motivoCentral = '') {
        return executarSolicitarRemanejamento({
            perfil,
            podeEditarRadio,
            empOrigem,
            ocorrenciaDestino,
            solicitacaoDestino,
            motivoCentral,
            setSalvandoSecao,
            setMensagemModal,
            carregarTudo,
        })
    }

    async function handleCancelarRemanejamento(remanejamentoId, prefixo = '') {
        return executarCancelarRemanejamento({
            perfil,
            podeEditarRadio,
            remanejamentoId,
            prefixo,
            setSalvandoSecao,
            setMensagemModal,
            carregarTudo,
        })
    }

    async function handleSalvarRadio(statusForcado = null) {
        return executarSalvarRadio({
            perfil,
            podeEditarRadio,
            ocorrenciaSelecionada,
            empenhosDaOcorrencia,
            viaturas,
            editRadio,
            statusForcado,
            setEditRadio,
            setSalvandoSecao,
            setMensagemModal,
            horaAtualHhMm,
            carregarTudo,
        })
    }

    return (
        <div className="space-y-4">
            <div className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-extrabold text-qth-orange flex items-center gap-2 uppercase">
                            <Radio className="w-4 h-4" />
                            Central de Regulação e Despacho
                        </h2>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                            Abertura TARM • Regulação Médica & IMV • Empenho Multi-VTR, Códigos J e QTA
                        </p>
                    </div>

                    {podeCriarOuEditarTarm && (
                        <div className="flex items-center gap-2">
                            {mostrarFormNova && (
                                <button
                                    type="button"
                                    onClick={descartarRascunhoNova}
                                    className="bg-slate-800 hover:bg-qth-red/80 text-slate-200 hover:text-white border border-slate-600 font-bold px-3 py-2 rounded-lg text-xs flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    DESCARTAR RASCUNHO
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => {
                                    setMostrarFormNova(!mostrarFormNova)
                                    setErroNova('')
                                }}
                                className="bg-qth-green hover:bg-green-700 text-white font-bold px-3.5 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                                {mostrarFormNova ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                                {mostrarFormNova ? 'OCULTAR FORMULÁRIO' : 'NOVA OCORRÊNCIA'}
                            </button>
                        </div>
                    )}
                </div>

                {/* Formulário de Nova Ocorrência (TARM) */}
                {mostrarFormNova && podeCriarOuEditarTarm && (
                    <FormNovaOcorrencia
                        formNova={formNova}
                        setFormNova={setFormNova}
                        criandoOcorrencia={criandoOcorrencia}
                        erroNova={erroNova}
                        listaEstados={listaEstados}
                        cidadesNovaUrb={cidadesNovaUrb}
                        cidadesNovaRod={cidadesNovaRod}
                        cidadesNovaOrig={cidadesNovaOrig}
                        cidadesNovaDest={cidadesNovaDest}
                        onSubmit={handleCriarOcorrencia}
                        onDescartar={descartarRascunhoNova}
                    />
                )}

                {/* Sub-abas por Status + Resumo Geral + Plantões / Tripulações */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-700/70 pb-3">
                    {SUB_ABAS_STATUS.map((aba) => {
                        const ativa = subAbaStatus === aba.id
                        const qtd = contadoresSubAbas[aba.id] ?? 0
                        return (
                            <button
                                key={aba.id}
                                type="button"
                                onClick={() => {
                                    setSubAbaStatus(aba.id)
                                    if (aba.id !== 'RESUMO_GERAL') {
                                        setChipsStatusGeral([])
                                    }
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold uppercase flex items-center gap-1.5 cursor-pointer transition-colors border ${ativa
                                    ? 'bg-qth-orange text-white border-qth-orange'
                                    : 'bg-qth-bg/70 text-slate-300 border-slate-700 hover:border-slate-500'
                                    }`}
                            >
                                <span>{aba.label}</span>
                                <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded-full ${ativa ? 'bg-black/30 text-white' : 'bg-slate-800 text-slate-400'
                                        }`}
                                >
                                    {qtd}
                                </span>
                            </button>
                        )
                    })}

                    {podeGerenciarPlantoes && (
                        <button
                            type="button"
                            onClick={() => setSubAbaStatus('PLANTOES_TRIPULACOES')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold uppercase flex items-center gap-1.5 cursor-pointer transition-colors border ${subAbaStatus === 'PLANTOES_TRIPULACOES'
                                ? 'bg-qth-orange text-white border-qth-orange'
                                : 'bg-qth-bg/70 text-sky-300 border-sky-500/40 hover:border-sky-400'
                                }`}
                        >
                            <Users className="w-3.5 h-3.5" />
                            <span>PLANTÕES / TRIPULAÇÕES</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-200">
                                {plantoesAtivos.length}
                            </span>
                        </button>
                    )}
                </div>

                {subAbaStatus === 'PLANTOES_TRIPULACOES' && podeGerenciarPlantoes ? (
                    <Suspense
                        fallback={
                            <div className="text-center py-8 text-xs text-slate-400 animate-pulse">
                                CARREGANDO PLANTÕES E TRIPULAÇÕES...
                            </div>
                        }
                    >
                        <AbaPlantoesTripulacoes
                            perfil={perfil}
                            viaturas={viaturas}
                            plantoesAtivos={plantoesAtivos}
                            mapaInstituicoes={mapaInstituicoes}
                            onAtualizado={() => carregarTudo({ silencioso: true })}
                        />
                    </Suspense>
                ) : (
                    <>
                        {/* Barra de Pesquisa Global, Datas, Exportação e Filtros Inteligentes */}
                        <div className="bg-qth-bg/70 border border-slate-700/80 rounded-xl p-3 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="relative flex-1 min-w-[220px]">
                                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type="text"
                                        value={buscaTexto}
                                        onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
                                        placeholder="PESQUISAR Nº OCORRÊNCIA, SOLICITANTE, MOTIVO, ENDEREÇO, COORDENADAS OU VTR..."
                                        className="w-full bg-qth-card border border-slate-600 rounded-lg pl-9 pr-8 py-2 text-xs font-semibold text-white placeholder-slate-500 uppercase focus:outline-none focus:border-qth-orange"
                                    />
                                    {buscaTexto && (
                                        <button
                                            type="button"
                                            onClick={() => setBuscaTexto('')}
                                            className="text-slate-400 hover:text-white absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setFiltroHojeAbertas((prev) => !prev)}
                                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold uppercase flex items-center gap-1 cursor-pointer transition-colors border ${filtroHojeAbertas
                                            ? 'bg-qth-orange text-white border-qth-orange'
                                            : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border-amber-500/40'
                                            }`}
                                        title="Filtrar ocorrências abertas ou em andamento da data atual"
                                    >
                                        <Calendar className="w-3.5 h-3.5" />
                                        HOJE
                                    </button>
                                    <span className="text-[11px] font-bold text-slate-300 bg-qth-card border border-slate-700 px-2.5 py-1.5 rounded-lg">
                                        {ocorrenciasFiltradas.length} RESULTADOS
                                    </span>
                                    <button
                                        type="button"
                                        disabled={Boolean(exportandoFormato)}
                                        onClick={() => handleExportarCentral('CSV')}
                                        className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                        <FileText className="w-3.5 h-3.5 text-sky-300" />
                                        CSV
                                    </button>
                                    <button
                                        type="button"
                                        disabled={Boolean(exportandoFormato)}
                                        onClick={() => handleExportarCentral('EXCEL')}
                                        className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
                                        EXCEL
                                    </button>
                                    <button
                                        type="button"
                                        disabled={Boolean(exportandoFormato)}
                                        onClick={() => handleExportarCentral('WORD')}
                                        className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                        <FileText className="w-3.5 h-3.5 text-blue-300" />
                                        WORD
                                    </button>
                                    <button
                                        type="button"
                                        disabled={Boolean(exportandoFormato)}
                                        onClick={() => handleExportarCentral('PDF')}
                                        className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                        <Printer className="w-3.5 h-3.5 text-amber-300" />
                                        PDF / IMPRIMIR
                                    </button>
                                    {temFiltroAtivo && (
                                        <button
                                            type="button"
                                            onClick={limparFiltros}
                                            className="bg-slate-800 hover:bg-slate-700 text-qth-orange border border-slate-600 font-bold px-2.5 py-1.5 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer"
                                        >
                                            <RotateCcw className="w-3 h-3" />
                                            LIMPAR FILTROS
                                        </button>
                                    )}
                                </div>
                            </div>

                            {mensagemRelatorioCentral && (
                                <div className="text-[11px] font-semibold text-sky-200 bg-slate-900/70 border border-slate-700 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                                    <Download className="w-3.5 h-3.5 text-qth-orange shrink-0" />
                                    <span>{mensagemRelatorioCentral}</span>
                                </div>
                            )}

                            {/* Filtro por Data Única e Intervalo entre Datas */}
                            <div className="flex flex-wrap items-center gap-3 bg-qth-card/70 border border-slate-700/70 rounded-lg px-3 py-2 text-xs">
                                <span className="text-[10px] font-extrabold text-sky-300 uppercase flex items-center gap-1">
                                    <Calendar className="w-3.5 h-3.5" />
                                    Data / Período:
                                </span>
                                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
                                    <span>Data única:</span>
                                    <input
                                        type="date"
                                        value={filtroDataUnica}
                                        onChange={(e) => setFiltroDataUnica(e.target.value)}
                                        className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
                                    />
                                </label>
                                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
                                    <span>De:</span>
                                    <input
                                        type="date"
                                        value={filtroDataInicio}
                                        onChange={(e) => setFiltroDataInicio(e.target.value)}
                                        className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
                                    />
                                </label>
                                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
                                    <span>Até:</span>
                                    <input
                                        type="date"
                                        value={filtroDataFim}
                                        onChange={(e) => setFiltroDataFim(e.target.value)}
                                        className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
                                    />
                                </label>
                            </div>

                            {/* Chips Múltiplos de Status das Ocorrências (apenas na aba RESUMO GERAL) */}
                            {subAbaStatus === 'RESUMO_GERAL' && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => alternarChipStatusGeral('TODOS')}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer transition-colors border ${chipsStatusGeral.length === 0
                                            ? 'bg-qth-orange text-white border-qth-orange'
                                            : 'bg-qth-card/80 text-slate-300 border-slate-700 hover:border-slate-500'
                                            }`}
                                    >
                                        <span>TODAS</span>
                                        <span
                                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${chipsStatusGeral.length === 0
                                                ? 'bg-black/30 text-white'
                                                : 'bg-slate-800 text-slate-400'
                                                }`}
                                        >
                                            {contadoresSubAbas.RESUMO_GERAL}
                                        </span>
                                    </button>

                                    {[
                                        { id: 'PENDENTE', label: 'PENDENTES', qtd: contadoresSubAbas.PENDENTE },
                                        { id: 'DESPACHADA', label: 'DESPACHADAS', qtd: contadoresSubAbas.DESPACHADA },
                                        { id: 'EM_ANDAMENTO', label: 'EM ANDAMENTO', qtd: contadoresSubAbas.EM_ANDAMENTO },
                                        { id: 'FINALIZADA', label: 'FINALIZADAS', qtd: contadoresSubAbas.FINALIZADA },
                                        { id: 'CANCELADA', label: 'CANCELADAS / QTA', qtd: contadoresSubAbas.CANCELADA },
                                    ].map((chip) => {
                                        const ativo = chipsStatusGeral.includes(chip.id)
                                        return (
                                            <button
                                                key={chip.id}
                                                type="button"
                                                onClick={() => alternarChipStatusGeral(chip.id)}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer transition-colors border ${ativo
                                                    ? 'bg-qth-orange text-white border-qth-orange'
                                                    : 'bg-qth-card/80 text-slate-300 border-slate-700 hover:border-slate-500'
                                                    }`}
                                            >
                                                <span>{chip.label}</span>
                                                <span
                                                    className={`text-[10px] px-1.5 py-0.2 rounded-full ${ativo
                                                        ? 'bg-black/30 text-white'
                                                        : 'bg-slate-800 text-slate-400'
                                                        }`}
                                                >
                                                    {chip.qtd}
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}

                            <div className={`grid grid-cols-1 sm:grid-cols-2 ${isMaster ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-2.5`}>
                                {isMaster && (
                                    <FiltroMultiSelecao
                                        label="Instituição / Consórcio"
                                        opcoes={opcoesInstituicoesFiltro}
                                        valores={filtroInstituicoes}
                                        onChange={setFiltroInstituicoes}
                                        placeholderVazio="TODAS"
                                    />
                                )}

                                <FiltroMultiSelecao
                                    label="Prioridade"
                                    opcoes={PRIORIDADES.map((p) => ({ value: p.id, label: p.label }))}
                                    valores={filtroPrioridades}
                                    onChange={setFiltroPrioridades}
                                    placeholderVazio="TODAS"
                                />

                                <FiltroMultiSelecao
                                    label="Natureza"
                                    opcoes={NATUREZAS_ATENDIMENTO}
                                    valores={filtroNaturezas}
                                    onChange={setFiltroNaturezas}
                                    placeholderVazio="TODAS"
                                />

                                <FiltroMultiSelecao
                                    label="Município"
                                    opcoes={opcoesMunicipiosFiltro}
                                    valores={filtroMunicipios}
                                    onChange={setFiltroMunicipios}
                                    placeholderVazio="TODOS"
                                />

                                <FiltroMultiSelecao
                                    label="Viatura Empenhada"
                                    opcoes={opcoesViaturasFiltro}
                                    valores={filtroViaturas}
                                    onChange={setFiltroViaturas}
                                    placeholderVazio="TODAS"
                                />

                                <FiltroMultiSelecao
                                    label="Vítimas / IMV"
                                    opcoes={[
                                        { value: 'MULTIPLAS_VITIMAS', label: 'MÚLTIPLAS VÍTIMAS (2+)' },
                                        { value: 'IMV_ATIVO', label: 'IMV ATIVO' },
                                    ]}
                                    valores={filtroImv}
                                    onChange={setFiltroImv}
                                    placeholderVazio="TODAS"
                                />
                            </div>
                        </div>

                        {/* Listagem de Cards das Ocorrências */}
                        {carregando ? (
                            <p className="text-xs text-slate-400 text-center py-6">
                                CARREGANDO OCORRÊNCIAS...
                            </p>
                        ) : ocorrenciasFiltradas.length === 0 ? (
                            <div className="text-center py-8 space-y-2">
                                <p className="text-xs text-slate-400">
                                    NENHUMA OCORRÊNCIA ENCONTRADA NESTA ABA COM OS FILTROS ATUAIS.
                                </p>
                                {temFiltroAtivo && (
                                    <button
                                        type="button"
                                        onClick={limparFiltros}
                                        className="text-xs font-bold text-qth-orange hover:underline cursor-pointer"
                                    >
                                        LIMPAR FILTROS
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {ocorrenciasFiltradas.map((oc) => {
                                    const prioMeta = obterMetaPrioridade(oc.prioridade)
                                    const vtrsOc = empenhosPorOcorrencia.get(oc.id) || []
                                    const enderecoFmt = formatarEnderecoOcorrencia(oc)
                                    const urlRotaCard = construirUrlRota(oc)
                                    const qtdVit = Math.max(1, parseInt(oc.numero_vitimas, 10) || 1)
                                    const balancoCard = calcularBalancoVitimas(oc, vtrsOc)
                                    const nomeConsorcio = mapaInstituicoes[oc.instituicao_id] || ''
                                    const isFinalizadaCard = String(oc.status_ocorrencia || '').toUpperCase() === 'FINALIZADA'
                                    const qtaPendenteCard = Boolean(oc.encerrada_com_qta_pendente)

                                    return (
                                        <div
                                            key={oc.id}
                                            onClick={() => abrirOcorrencia(oc, 'RESUMO')}
                                            className={`bg-qth-bg/75 border-2 rounded-xl p-3.5 space-y-2.5 cursor-pointer transition-all ${oc.protocolo_imv
                                                ? 'border-qth-red bg-red-950/20 shadow-lg shadow-qth-red/20 hover:border-red-400'
                                                : prioMeta.card
                                                }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-sm font-extrabold text-white">
                                                            OCORRÊNCIA #{oc.numero_ocorrencia || 'S/N'}
                                                        </span>
                                                        {isMaster && nomeConsorcio && (
                                                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-sky-950/70 text-sky-300 border border-sky-500/40 uppercase flex items-center gap-1">
                                                                <Building2 className="w-3 h-3" />
                                                                {nomeConsorcio}
                                                            </span>
                                                        )}
                                                        <span
                                                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border uppercase ${prioMeta.badge}`}
                                                        >
                                                            {prioMeta.label}
                                                        </span>
                                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-600 uppercase">
                                                            {oc.status_ocorrencia}
                                                        </span>
                                                        {isFinalizadaCard && qtaPendenteCard && (
                                                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/50 uppercase">
                                                                QTA PENDENTE
                                                            </span>
                                                        )}
                                                        {oc.protocolo_imv ? (
                                                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-qth-red text-white uppercase">
                                                                IMV ATIVO
                                                            </span>
                                                        ) : (
                                                            qtdVit >= 2 && (
                                                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-qth-yellow/25 text-yellow-200 border border-qth-yellow/60 uppercase">
                                                                    {qtdVit} VÍTIMAS
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                    <p className="text-xs font-bold text-qth-orange mt-1 uppercase">
                                                        {oc.tipo_atendimento} • {oc.motivo || 'MOTIVO NÃO INFORMADO'}
                                                    </p>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    {urlRotaCard && (
                                                        <a
                                                            href={urlRotaCard}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="px-2 py-1 rounded-lg bg-qth-blue/30 hover:bg-qth-blue text-blue-200 hover:text-white border border-blue-500/40 text-[10px] font-extrabold flex items-center gap-1"
                                                            title="Abrir rota direta no GPS/Maps"
                                                        >
                                                            <Navigation className="w-3 h-3" />
                                                            ROTA
                                                        </a>
                                                    )}
                                                    <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                                                        <Users className="w-3.5 h-3.5" />
                                                        {balancoCard.embarcadasVtr}/{qtdVit}
                                                    </span>
                                                </div>
                                            </div>

                                            <p className="text-[11px] text-slate-300 flex items-start gap-1.5">
                                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                                <span className="uppercase">{enderecoFmt}</span>
                                            </p>

                                            {oc.quadro_clinico && (
                                                <p className="text-[11px] text-slate-300 bg-qth-card/80 border border-slate-700/70 rounded-lg px-2.5 py-1.5 line-clamp-2">
                                                    <strong className="text-qth-orange uppercase">QUADRO CLÍNICO:</strong>{' '}
                                                    {oc.quadro_clinico}
                                                </p>
                                            )}

                                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-700/60">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {vtrsOc.length === 0 ? (
                                                        <span className="text-[10px] font-bold text-slate-400">
                                                            SEM VTR EMPENHADA
                                                        </span>
                                                    ) : (
                                                        vtrsOc.map((emp) => {
                                                            const totalCorEmp = somarCoresVtr(emp.vitimas_cores)
                                                            const stEmpUpper = String(emp.status_empenho || '').trim().toUpperCase()
                                                            const marcaQta = Boolean(emp.em_qta_orfao) || stEmpUpper === 'QTA' || stEmpUpper.includes('[QTA]')
                                                            const statusBadge =
                                                                marcaQta && !stEmpUpper.includes('[QTA]')
                                                                    ? `${stEmpUpper} [QTA]`
                                                                    : stEmpUpper
                                                            return (
                                                                <span
                                                                    key={emp.id}
                                                                    className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-qth-blue/25 text-blue-200 border border-blue-500/40 uppercase"
                                                                >
                                                                    {emp.prefixo} ({statusBadge}
                                                                    {totalCorEmp > 0 ? ` • ${totalCorEmp} VÍTIMA(S)` : ''})
                                                                </span>
                                                            )
                                                        })
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
                                                    {oc.codigo_j && (
                                                        <span className="text-green-400 uppercase">{oc.codigo_j}</span>
                                                    )}
                                                    {oc.codigo_qta && (
                                                        <span className="text-yellow-300 uppercase">{oc.codigo_qta}</span>
                                                    )}
                                                    <span className="text-qth-orange">ABRIR ›</span>
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Balões empilháveis de recusa de acionamento para o Rádio Operador */}
            <NotificacoesRecusaVtr
                notificacoes={notificacoesRecusaAtivas}
                salvandoSecao={salvandoSecao}
                onFecharNotificacao={fecharNotificacaoRecusa}
                onReempenharViatura={handleReempenharNotificacaoRecusa}
                onSelecionarOutroRecurso={handleSelecionarOutroRecursoRecusa}
            />

            {/* Prompt pós-empenho para cobrir ocorrência anterior que perdeu recurso */}
            {promptOcorrenciaOrfa && podeEditarRadio && (
                <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-3">
                    <div className="bg-qth-card border border-qth-orange rounded-2xl w-full max-w-lg p-4 space-y-4 shadow-2xl">
                        <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1">
                                <p className="text-xs font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
                                    <Truck className="w-4 h-4" />
                                    RECURSO REMANEJADO ({promptOcorrenciaOrfa.prefixoVtr})
                                </p>
                                <h3 className="text-sm font-extrabold text-white uppercase">
                                    Deseja empenhar um novo recurso para a ocorrência #
                                    {promptOcorrenciaOrfa.numeroOcorrencia || 'S/N'}?
                                </h3>
                                <p className="text-[11px] text-slate-300">
                                    A ocorrência anterior permanece aberta para receber outro recurso. Selecione uma viatura disponível abaixo ou clique em não empenhar agora.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    setPromptOcorrenciaOrfa(null)
                                    setViaturaSubstitutaOrfa('')
                                }}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-qth-red text-slate-200 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                            {viaturasDisponiveisParaOrfa.length === 0 ? (
                                <p className="text-xs text-slate-400 py-3 text-center">
                                    Nenhuma viatura disponível encontrada para esta ocorrência.
                                </p>
                            ) : (
                                viaturasDisponiveisParaOrfa.map((vtr) => {
                                    const prefUpper = (vtr.prefixo || '').trim().toUpperCase()
                                    const stUpper = (vtr.status || 'DISPONIVEL').trim().toUpperCase()
                                    const selecionada = viaturaSubstitutaOrfa === prefUpper
                                    return (
                                        <button
                                            key={vtr.id}
                                            type="button"
                                            onClick={() => setViaturaSubstitutaOrfa(prefUpper)}
                                            className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-2 text-xs font-extrabold uppercase cursor-pointer transition-all ${selecionada
                                                ? 'bg-qth-orange/25 border-qth-orange text-white ring-1 ring-qth-orange'
                                                : 'bg-qth-bg/80 border-slate-700 text-slate-200 hover:border-slate-500'
                                                }`}
                                        >
                                            <span>
                                                {prefUpper}{' '}
                                                <span className="text-[10px] font-bold text-slate-400">
- {vtr.tipo || 'VTR'} • {vtr.base_cidade || vtr.cidade || ''}
                                                </span>
                                            </span>
                                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-emerald-300 border border-emerald-500/40">
                                                {stUpper}
                                            </span>
                                        </button>
                                    )
                                })
                            )}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-700">
                            <button
                                type="button"
                                disabled={salvandoSecao}
                                onClick={() => {
                                    setPromptOcorrenciaOrfa(null)
                                    setViaturaSubstitutaOrfa('')
                                }}
                                className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-3.5 py-2 rounded-lg text-xs uppercase cursor-pointer"
                            >
                                NÃO, NÃO EMPENHAR AGORA
                            </button>

                            <button
                                type="button"
                                disabled={salvandoSecao || !viaturaSubstitutaOrfa}
                                onClick={handleEmpenharViaturaSubstitutaNaOrfa}
                                className="bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-extrabold px-4 py-2 rounded-lg text-xs uppercase cursor-pointer"
                            >
                                {salvandoSecao ? 'EMPENHANDO...' : 'EMPENHAR RECURSO'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal / Tela Interna da Ocorrência com 4 Abas */}
            <ModalOcorrencia
                ocorrenciaSelecionada={ocorrenciaSelecionada}
                editTarm={editTarm}
                setEditTarm={setEditTarm}
                editRegulador={editRegulador}
                setEditRegulador={setEditRegulador}
                editRadio={editRadio}
                setEditRadio={setEditRadio}
                abaInterna={abaInterna}
                setAbaInterna={setAbaInterna}
                mensagemModal={mensagemModal}
                setMensagemModal={setMensagemModal}
                fecharModalOcorrencia={fecharModalOcorrencia}
                podeCriarOuEditarTarm={podeCriarOuEditarTarm}
                podeEditarClinicaPaciente={podeEditarClinicaPaciente}
                podeEditarRegulador={podeEditarRegulador}
                podeEditarRadio={podeEditarRadio}
                salvandoSecao={salvandoSecao}
                listaEstados={listaEstados}
                cidadesEditTarmUrb={cidadesEditTarmUrb}
                cidadesEditTarmRod={cidadesEditTarmRod}
                cidadesEditTarmOrig={cidadesEditTarmOrig}
                cidadesEditTarmDest={cidadesEditTarmDest}
                empenhosDaOcorrencia={empenhosDaOcorrencia}
                todosEmpenhos={empenhos}
                ocorrencias={ocorrencias}
                evolucoesDaOcorrencia={evolucoesDaOcorrencia}
                viaturas={viaturas}
                bases={bases}
                remanejamentos={remanejamentos}
                plantoesAtivos={plantoesAtivos}
                mapaInstituicoes={mapaInstituicoes}
                rascunhosVtr={rascunhosVtr}
                novoPacientePorVtr={novoPacientePorVtr}
                setNovoPacientePorVtr={setNovoPacientePorVtr}
                novaEvolucaoPorPaciente={novaEvolucaoPorPaciente}
                setNovaEvolucaoPorPaciente={setNovaEvolucaoPorPaciente}
                novoPacienteCena={novoPacienteCena}
                setNovoPacienteCena={setNovoPacienteCena}
                handleAdicionarPacienteCena={handleAdicionarPacienteCena}
                handleAtualizarPacienteCenaLocal={handleAtualizarPacienteCenaLocal}
                handleRemoverPacienteCena={handleRemoverPacienteCena}
                handleEnviarRecursosImediato={handleEnviarRecursosImediato}
                handleAlternarApoioImediato={handleAlternarApoioImediato}
                handleAlterarPrioridadeImediata={handleAlterarPrioridadeImediata}
                novaEvolucaoTexto={novaEvolucaoTexto}
                setNovaEvolucaoTexto={setNovaEvolucaoTexto}
                setNovoQuadroClinicoRapido={setNovoQuadroClinicoRapido}
                viaturaParaEmpenhar={viaturaParaEmpenhar}
                setViaturaParaEmpenhar={setViaturaParaEmpenhar}
                pacientesDisponiveisRegulador={pacientesDisponiveisRegulador}
                recursosOrdenadosMiniPainel={recursosOrdenadosMiniPainel}
                normalizarRecursosSolicitados={normalizarRecursosSolicitados}
                renderPainelBalancoVitimas={renderPainelBalancoVitimas}
                obterDraftVtr={obterDraftVtr}
                handleSalvarTarm={handleSalvarTarm}
                handleAdicionarPacienteNaVtr={handleAdicionarPacienteNaVtr}
                handleAtualizarCampoPacienteLocal={handleAtualizarCampoPacienteLocal}
                handleSalvarPacienteNaVtr={handleSalvarPacienteNaVtr}
                handleRemoverPacienteNaVtr={handleRemoverPacienteNaVtr}
                handleSalvarRegulador={handleSalvarRegulador}
                handleAdicionarEvolucao={handleAdicionarEvolucao}
                handleEmpenharViatura={handleEmpenharViatura}
                handleAtualizarStatusEmpenho={handleAtualizarStatusEmpenho}
                handleDesvincularEmpenho={handleDesvincularEmpenho}
                handleSolicitarRemanejamento={handleSolicitarRemanejamento}
                handleCancelarRemanejamento={handleCancelarRemanejamento}
                alterarHorarioEStatusVtr={alterarHorarioEStatusVtr}
                horaAtualHhMm={horaAtualHhMm}
                handleSalvarHorariosVtr={handleSalvarHorariosVtr}
                handleAlterarCorVtr={handleAlterarCorVtr}
                handleSalvarRadio={handleSalvarRadio}
                handleRemoverSolicitacaoDespacho={handleRemoverSolicitacaoDespacho}
            />
        </div>
    )
}
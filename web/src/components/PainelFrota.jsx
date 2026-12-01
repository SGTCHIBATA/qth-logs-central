import { useEffect, useState, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { registrarAuditoria, registrarAlteracoesEmLote } from '../lib/auditoria'
import SelectPesquisavel from './SelectPesquisavel'
import FiltroMultiSelecao from './FiltroMultiSelecao'
import cidadesData from '../data/cidades.json'
import {
  Truck,
  Plus,
  Edit3,
  Trash2,
  Save,
  X,
  Gauge,
  Search,
  RotateCcw,
  Building2,
  KeyRound,
  Copy,
  Check,
  Users,
  Lock,
} from 'lucide-react'

const TIPOS_VTR = ['USA', 'USB', 'MOTOLANCIA', 'AEROMEDICO', 'VIR', 'APOIO']
const STATUS_VTR = [
  'DISPONIVEL',
  'ACIONADA',
  'EMPENHADA',
  'QTI',
  'NO QTH',
  'QTI UNIDADE SAUDE',
  'NA UNIDADE SAUDE',
  'QTI BASE QAP',
  'QTI BASE SEM CONDICOES',
  'SEM CONDICOES',
  'INTERCORRENCIA',
  'BAIXADA',
]

const STATUS_LIVRES_QAP = ['DISPONIVEL', 'QTI BASE QAP']
const STATUS_EM_ATENDIMENTO = [
  'ACIONADA',
  'EMPENHADA',
  'QTI',
  'NO QTH',
  'QTI UNIDADE SAUDE',
  'NA UNIDADE SAUDE',
]
const STATUS_INDISPONIVEIS = [
  'SEM CONDICOES',
  'QTI BASE SEM CONDICOES',
  'INTERCORRENCIA',
  'BAIXADA',
]

const STATUS_ENCERRADOS_EMP = new Set([
  'CONCLUIDA',
  'FINALIZADA',
  'ENCERRADA',
  'CANCELADA',
])

const JANELA_PING_ONLINE_MS = 90_000

const FORM_INICIAL = {
  prefixo: '',
  placa: '',
  tipo: '',
  instituicao_id: '',
  estado: '',
  cidade: '',
  km_atual: '',
  status: '',
  possui_app: true,
}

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

function normalizarListaTripulacao(raw) {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => String(item || '').trim().toUpperCase())
          .filter(Boolean)
      )
    )
  }
  if (typeof raw === 'string' && raw.trim()) {
    return Array.from(
      new Set(
        raw
          .split(/[,;|]+/)
          .map((item) => item.trim().toUpperCase())
          .filter(Boolean)
      )
    )
  }
  return []
}

function formatarTripulacaoCard(trip) {
  if (!trip || typeof trip !== 'object') return []
  const itens = []
  if (trip.condutor) itens.push(`CONDUTOR: ${String(trip.condutor).toUpperCase()}`)
  if (trip.medico) itens.push(`MÉDICO: ${String(trip.medico).toUpperCase()}`)
  if (trip.enfermeiro) itens.push(`ENFERMEIRO: ${String(trip.enfermeiro).toUpperCase()}`)
  if (trip.tecnico) itens.push(`TÉCNICO: ${String(trip.tecnico).toUpperCase()}`)

  const estagios = normalizarListaTripulacao(trip.estagios || trip.estagio)
  if (estagios.length > 0) itens.push(`ESTÁGIO: ${estagios.join(', ')}`)

  const alunos = normalizarListaTripulacao(trip.alunos || trip.aluno)
  if (alunos.length > 0) itens.push(`ALUNO: ${alunos.join(', ')}`)

  return itens
}

function gerarCredenciaisRecurso(prefixo, instituicaoObj) {
  const limpo = String(prefixo || '').trim().toUpperCase()
  const semEspaco = limpo.replace(/\s+/g, '')
  const sigla = String(instituicaoObj?.sigla || '').trim().toUpperCase().replace(/\s+/g, '')
  const uf = String(instituicaoObj?.uf || '').trim().toUpperCase().replace(/\s+/g, '')

  if (!semEspaco) {
    return {
      loginRecurso: '',
      emailLogin: '',
      senhaPadrao: '',
    }
  }

  const emailComposto =
    sigla && uf
      ? `${semEspaco}${sigla}${uf}@QTHLOGS.LOCAL`
      : `${semEspaco}@QTHLOGS.LOCAL`

  return {
    loginRecurso: limpo,
    emailLogin: emailComposto,
    senhaPadrao: `${semEspaco}@123`,
  }
}

export default function PainelFrota({ perfil }) {
  const [viaturas, setViaturas] = useState([])
  const [veiculos, setVeiculos] = useState([])
  const [instituicoes, setInstituicoes] = useState([])
  const [plantoesAtivos, setPlantoesAtivos] = useState([])
  const [empenhosAtivos, setEmpenhosAtivos] = useState([])
  const [ocorrenciasMap, setOcorrenciasMap] = useState({})
  const [carregando, setCarregando] = useState(true)
  const [form, setForm] = useState(FORM_INICIAL)
  const [editandoId, setEditandoId] = useState(null)
  const [vtrOriginal, setVtrOriginal] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [credencialGerada, setCredencialGerada] = useState(null)
  const [copiado, setCopiado] = useState(false)

  // Modal de alteração/redefinição de senha por coordenador ou gestor
  const [vtrSenhaAlvo, setVtrSenhaAlvo] = useState(null)
  const [novaSenhaRecurso, setNovaSenhaRecurso] = useState('')
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const [erroSenha, setErroSenha] = useState('')

  // Pesquisa global e filtros da aba FROTA
  const [buscaTexto, setBuscaTexto] = useState('')
  const [chipGrupo, setChipGrupo] = useState('TODOS')
  const [filtroStatuses, setFiltroStatuses] = useState([])
  const [filtroTipos, setFiltroTipos] = useState([])
  const [filtroInstituicoes, setFiltroInstituicoes] = useState([])
  const [filtroCidades, setFiltroCidades] = useState([])
  const [filtroEstados, setFiltroEstados] = useState([])
  const [filtroVinculosPlaca, setFiltroVinculosPlaca] = useState([])

  const cargoUpper = String(perfil?.cargo || perfil?.role || '').toUpperCase()
  const isRadioOperador = cargoUpper.includes('RADIO') && !cargoUpper.includes('COORD') && !cargoUpper.includes('GEST')
  const podeGerirEstruturaFrota = useMemo(() => {
    if (perfil?.is_platform_owner) return true
    if (!cargoUpper) return true
    return cargoUpper.includes('COORD') || cargoUpper.includes('GEST') || cargoUpper.includes('ADMIN')
  }, [perfil, cargoUpper])

  const podeGerirSenha = podeGerirEstruturaFrota
  const podeEditarStatusOperacional = podeGerirEstruturaFrota || isRadioOperador

  const instituicaoSelecionadaObj = useMemo(
    () => instituicoes.find((i) => i.id === (form.instituicao_id || perfil?.instituicao_id)) || null,
    [instituicoes, form.instituicao_id, perfil?.instituicao_id]
  )

  const previaCredencial = useMemo(
    () => gerarCredenciaisRecurso(form.prefixo, instituicaoSelecionadaObj),
    [form.prefixo, instituicaoSelecionadaObj]
  )

  const listaEstados = useMemo(
    () => (cidadesData?.estados || []).map((e) => e.sigla.toUpperCase()).sort(),
    []
  )

  const listaCidades = useMemo(() => {
    const est = (cidadesData?.estados || []).find(
      (e) => e.sigla.toUpperCase() === (form.estado || '').toUpperCase()
    )
    return est ? est.cidades.map((c) => c.toUpperCase()).sort() : []
  }, [form.estado])

  const mapaInstituicoes = useMemo(() => {
    const map = {}
    for (const inst of instituicoes) {
      map[inst.id] = (inst.sigla || inst.nome || '').toUpperCase()
    }
    return map
  }, [instituicoes])

  const mapaInstituicoesObj = useMemo(() => {
    const map = {}
    for (const inst of instituicoes) {
      map[inst.id] = inst
    }
    return map
  }, [instituicoes])

  const opcoesInstituicoesFiltro = useMemo(
    () => instituicoes.map((inst) => (inst.sigla || inst.nome || '').toUpperCase()).filter(Boolean).sort(),
    [instituicoes]
  )

  const opcoesPlacas = useMemo(
    () => veiculos.map((v) => v.placa.toUpperCase()).sort(),
    [veiculos]
  )

  const opcoesCidadesFiltro = useMemo(() => {
    const setCid = new Set()
    for (const v of viaturas) {
      const c = (v.cidade || v.base_cidade || '').trim().toUpperCase()
      if (c) setCid.add(c)
    }
    return Array.from(setCid).sort()
  }, [viaturas])

  const opcoesEstadosFiltro = useMemo(() => {
    const setUf = new Set()
    for (const v of viaturas) {
      const uf = (v.estado || '').trim().toUpperCase()
      if (uf) setUf.add(uf)
    }
    return Array.from(setUf).sort()
  }, [viaturas])

  useEffect(() => {
    buscarFrota()

    const channel = supabase
      .channel('frota-e-veiculos-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'viaturas' },
        () => buscarFrota()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'veiculos' },
        () => buscarFrota()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'instituicoes' },
        () => buscarFrota()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'viatura_plantoes' },
        () => buscarFrota()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ocorrencia_viaturas' },
        () => buscarFrota()
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  async function buscarFrota() {
    const [
      { data: dataVtrs, error: errVtrs },
      { data: dataVecs },
      { data: dataInsts },
      { data: dataPl },
      { data: dataEmp },
      { data: dataOc },
    ] = await Promise.all([
      supabase
        .from('viaturas')
        .select('*, veiculo:veiculos(id, placa, km_atual)')
        .order('prefixo', { ascending: true }),
      supabase.from('veiculos').select('*').order('placa', { ascending: true }),
      supabase.from('instituicoes').select('*').order('nome', { ascending: true }),
      supabase.from('viatura_plantoes').select('*').eq('status', 'ATIVO'),
      supabase.from('ocorrencia_viaturas').select('*'),
      supabase.from('ocorrencias').select('id, numero_ocorrencia, status_ocorrencia'),
    ])

    if (!errVtrs && dataVtrs) setViaturas(dataVtrs)
    if (dataVecs) setVeiculos(dataVecs)
    if (dataInsts) setInstituicoes(dataInsts)
    if (dataPl) setPlantoesAtivos(dataPl)
    if (dataEmp) setEmpenhosAtivos(dataEmp)
    if (dataOc) {
      const m = {}
      for (const o of dataOc) {
        if (o?.id) m[o.id] = o
      }
      setOcorrenciasMap(m)
    }
    setCarregando(false)
  }

  const vinculoPorViatura = useMemo(() => {
    const mapa = new Map()
    for (const emp of empenhosAtivos || []) {
      const stUpper = String(emp?.status_empenho || '').trim().toUpperCase()
      if (STATUS_ENCERRADOS_EMP.has(stUpper)) continue

      const oc = ocorrenciasMap[emp.ocorrencia_id]
      const numOc = String(oc?.numero_ocorrencia || '').trim().toUpperCase()
      const emQta = Boolean(emp.em_qta_orfao) || stUpper === 'QTA' || stUpper.includes('[QTA]')
      const chave = emp.viatura_id || String(emp.prefixo || '').trim().toUpperCase()
      if (!chave) continue

      const anterior = mapa.get(chave)
      if (!anterior || (!anterior.emQta && emQta)) {
        mapa.set(chave, {
          empenho: emp,
          numeroOcorrencia: numOc ? `OC #${numOc}` : 'OC S/N',
          emQta,
        })
      }
    }
    return mapa
  }, [empenhosAtivos, ocorrenciasMap])

  const plantaoPorViatura = useMemo(() => {
    const mapa = new Map()
    for (const pl of plantoesAtivos || []) {
      if (String(pl?.status || '').toUpperCase() !== 'ATIVO') continue
      if (pl.viatura_id) mapa.set(pl.viatura_id, pl)
      if (pl.prefixo) mapa.set(String(pl.prefixo).trim().toUpperCase(), pl)
    }
    return mapa
  }, [plantoesAtivos])

  function obterInfoOperacionalVtr(vtr) {
    const comApp = isVtrComApp(vtr)
    const onlineApp = isVtrOnlineApp(vtr)
    const origemLabel = comApp
      ? (mapaInstituicoes[vtr.instituicao_id] || 'EXT')
      : 'EXT'
    const vinculo =
      vinculoPorViatura.get(vtr.id) ||
      vinculoPorViatura.get(String(vtr.prefixo || '').trim().toUpperCase()) ||
      null

    const stBruto = String(vinculo?.empenho?.status_empenho || vtr.status || 'DISPONIVEL')
      .trim()
      .toUpperCase()
    const statusBase = stBruto.replace(/\s*\[QTA\]\s*/gi, '').trim()
    const emQta = Boolean(vinculo?.emQta)
    const emAtendimento =
      Boolean(vinculo?.empenho) &&
      !STATUS_ENCERRADOS_EMP.has(statusBase) &&
      statusBase !== 'QTA'

    if (!comApp) {
      const baseLabel = emAtendimento ? 'EMPENHADA' : 'DISPONÍVEL'
      return {
        comApp: false,
        origemLabel: 'EXT',
        ocLabel: vinculo?.numeroOcorrencia || '',
        statusExibicao: vinculo?.numeroOcorrencia ? `${baseLabel} • ${vinculo.numeroOcorrencia}` : baseLabel,
        badgeClass: emAtendimento
          ? 'bg-qth-yellow/20 text-yellow-300 border-qth-yellow/50'
          : 'bg-qth-green/20 text-green-400 border-qth-green/50',
        tripulantes: [],
      }
    }

    const pl =
      plantaoPorViatura.get(vtr.id) ||
      plantaoPorViatura.get(String(vtr.prefixo || '').trim().toUpperCase()) ||
      null
    const tripulantes = formatarTripulacaoCard(pl?.tripulacao)

    if (!emAtendimento && !onlineApp) {
      return {
        comApp: true,
        origemLabel,
        ocLabel: vinculo?.numeroOcorrencia || '',
        statusExibicao: vinculo?.numeroOcorrencia ? `OFFLINE • ${vinculo.numeroOcorrencia}` : 'OFFLINE',
        badgeClass: 'bg-qth-red/25 text-red-400 border-red-500/60',
        tripulantes,
      }
    }

    if (!emAtendimento && onlineApp) {
      return {
        comApp: true,
        origemLabel,
        ocLabel: vinculo?.numeroOcorrencia || '',
        statusExibicao: vinculo?.numeroOcorrencia
          ? `ONLINE / DISPONÍVEL • ${vinculo.numeroOcorrencia}`
          : 'ONLINE / DISPONÍVEL',
        badgeClass: 'bg-qth-green/20 text-green-400 border-qth-green/50',
        tripulantes,
      }
    }

    const statusUnico = `${statusBase}${emQta ? ' [QTA]' : ''}`
    return {
      comApp: true,
      origemLabel,
      ocLabel: vinculo?.numeroOcorrencia || '',
      statusExibicao: vinculo?.numeroOcorrencia ? `${statusUnico} • ${vinculo.numeroOcorrencia}` : statusUnico,
      badgeClass: corStatus(statusBase),
      tripulantes,
    }
  }

  const temFiltroAtivo =
    buscaTexto.trim() !== '' ||
    chipGrupo !== 'TODOS' ||
    filtroStatuses.length > 0 ||
    filtroTipos.length > 0 ||
    filtroInstituicoes.length > 0 ||
    filtroCidades.length > 0 ||
    filtroEstados.length > 0 ||
    filtroVinculosPlaca.length > 0

  function limparFiltros() {
    setBuscaTexto('')
    setChipGrupo('TODOS')
    setFiltroStatuses([])
    setFiltroTipos([])
    setFiltroInstituicoes([])
    setFiltroCidades([])
    setFiltroEstados([])
    setFiltroVinculosPlaca([])
  }

  const viaturasFiltradas = useMemo(() => {
    const termo = buscaTexto.trim().toUpperCase()

    return viaturas.filter((vtr) => {
      const prefixo = (vtr.prefixo || '').toUpperCase()
      const placaReal = (vtr.veiculo?.placa || vtr.placa || '').toUpperCase()
      const kmReal = String(vtr.veiculo?.km_atual ?? vtr.km_atual ?? '').toUpperCase()
      const tipo = (vtr.tipo || '').toUpperCase()
      const nomeInst = (mapaInstituicoes[vtr.instituicao_id] || '').toUpperCase()
      const cidade = (vtr.cidade || vtr.base_cidade || '').toUpperCase()
      const estado = (vtr.estado || '').toUpperCase()
      const status = (vtr.status || '').toUpperCase()

      if (termo) {
        const match =
          prefixo.includes(termo) ||
          placaReal.includes(termo) ||
          nomeInst.includes(termo) ||
          cidade.includes(termo) ||
          estado.includes(termo) ||
          tipo.includes(termo) ||
          status.includes(termo) ||
          kmReal.includes(termo)
        if (!match) return false
      }

      if (chipGrupo === 'LIVRES' && !STATUS_LIVRES_QAP.includes(status)) return false
      if (chipGrupo === 'ATENDIMENTO' && !STATUS_EM_ATENDIMENTO.includes(status)) return false
      if (chipGrupo === 'INDISPONIVEIS' && !STATUS_INDISPONIVEIS.includes(status)) return false

      if (filtroStatuses.length > 0 && !filtroStatuses.includes(status)) return false
      if (filtroTipos.length > 0 && !filtroTipos.includes(tipo)) return false
      if (filtroInstituicoes.length > 0 && !filtroInstituicoes.includes(nomeInst)) return false
      if (filtroCidades.length > 0 && !filtroCidades.includes(cidade)) return false
      if (filtroEstados.length > 0 && !filtroEstados.includes(estado)) return false

      if (filtroVinculosPlaca.length > 0) {
        const temPlaca = Boolean(vtr.veiculo?.placa || vtr.placa)
        const bateVinculo =
          (filtroVinculosPlaca.includes('COM PLACA VINCULADA') && temPlaca) ||
          (filtroVinculosPlaca.includes('SEM PLACA VINCULADA') && !temPlaca)
        if (!bateVinculo) return false
      }

      return true
    })
  }, [
    viaturas,
    buscaTexto,
    chipGrupo,
    filtroStatuses,
    filtroTipos,
    filtroInstituicoes,
    filtroCidades,
    filtroEstados,
    filtroVinculosPlaca,
    mapaInstituicoes,
  ])

  function handlePlacaChange(novaPlaca) {
    const placaUpper = novaPlaca.trim().toUpperCase()
    const veiculoExistente = veiculos.find((v) => v.placa.toUpperCase() === placaUpper)

    setForm((prev) => ({
      ...prev,
      placa: placaUpper,
      km_atual: veiculoExistente ? veiculoExistente.km_atual || '' : prev.km_atual,
    }))
  }

  function iniciarEdicao(vtr) {
    const placaReal = (vtr.veiculo?.placa || vtr.placa || '').toUpperCase()
    const kmReal = vtr.veiculo?.km_atual ?? vtr.km_atual ?? ''

    setEditandoId(vtr.id)
    setVtrOriginal({ ...vtr, placa: placaReal, km_atual: kmReal })
    setForm({
      prefixo: (vtr.prefixo || '').toUpperCase(),
      placa: placaReal,
      tipo: (vtr.tipo || '').toUpperCase(),
      instituicao_id: vtr.instituicao_id || perfil?.instituicao_id || '',
      estado: (vtr.estado || '').toUpperCase(),
      cidade: (vtr.cidade || vtr.base_cidade || '').toUpperCase(),
      km_atual: kmReal,
      status: (vtr.status || '').toUpperCase(),
      possui_app: isVtrComApp(vtr),
    })
    setErro('')
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setVtrOriginal(null)
    setForm(FORM_INICIAL)
    setErro('')
  }

  async function handleAlterarStatusRapidoRadio(vtr, novoStatus) {
    if (!podeEditarStatusOperacional || !novoStatus) return
    const statusLimpo = String(novoStatus).trim().toUpperCase()
    const { error } = await supabase
      .from('viaturas')
      .update({
        status: statusLimpo,
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', vtr.id)

    if (!error) {
      await registrarAuditoria({
        perfil,
        tabela: 'viaturas',
        registroId: vtr.id,
        acao: 'EDICAO',
        campo: 'status',
        valorAnterior: vtr.status || '',
        valorNovo: statusLimpo,
      })
      buscarFrota()
    }
  }

  async function handleSalvar(e) {
    e.preventDefault()
    setErro('')

    if (isRadioOperador && !podeGerirEstruturaFrota) {
      if (!editandoId) {
        setErro('Rádio Operador não possui permissão para cadastrar novas viaturas.')
        return
      }
      setSalvando(true)
      const payloadRadio = {
        status: form.status.trim().toUpperCase(),
        possui_app: Boolean(form.possui_app),
        atualizado_em: new Date().toISOString(),
      }
      const { error } = await supabase
        .from('viaturas')
        .update(payloadRadio)
        .eq('id', editandoId)

      if (error) {
        setErro(`Erro ao atualizar status operacional: ${error.message}`)
      } else {
        await registrarAlteracoesEmLote({
          perfil,
          tabela: 'viaturas',
          registroId: editandoId,
          anterior: vtrOriginal,
          novo: payloadRadio,
          campos: ['status', 'possui_app'],
        })
        cancelarEdicao()
        buscarFrota()
      }
      setSalvando(false)
      return
    }

    const instituicaoEscolhida = form.instituicao_id || perfil?.instituicao_id || null
    if (!instituicaoEscolhida) {
      setErro('Selecione a Instituição Vinculada para criar/atualizar a credencial da viatura.')
      return
    }

    setSalvando(true)

    const prefixoUpper = form.prefixo.trim().toUpperCase()
    const placaUpper = form.placa.trim().toUpperCase()
    const kmLimpo = String(form.km_atual || '').replace(/\D/g, '')
    const cidadeUpper = form.cidade.trim().toUpperCase()

    const veiculoAnterior = veiculos.find((v) => v.placa.toUpperCase() === placaUpper)

    const { data: veiculoSalvo, error: errVeiculo } = await supabase
      .from('veiculos')
      .upsert(
        {
          placa: placaUpper,
          km_atual: kmLimpo,
          atualizado_em: new Date().toISOString(),
        },
        { onConflict: 'placa' }
      )
      .select()
      .single()

    if (errVeiculo || !veiculoSalvo) {
      setErro(`Erro ao salvar veículo (placa): ${errVeiculo?.message || 'Verifique os dados.'}`)
      setSalvando(false)
      return
    }

    if (veiculoAnterior && String(veiculoAnterior.km_atual || '') !== String(kmLimpo)) {
      await registrarAuditoria({
        perfil,
        tabela: 'veiculos',
        registroId: veiculoSalvo.id,
        acao: 'EDICAO',
        campo: `KM_PLACA_${placaUpper}`,
        valorAnterior: veiculoAnterior.km_atual || '0',
        valorNovo: kmLimpo || '0',
      })
    } else if (!veiculoAnterior) {
      await registrarAuditoria({
        perfil,
        tabela: 'veiculos',
        registroId: veiculoSalvo.id,
        acao: 'CRIACAO',
        campo: 'VEICULO',
        valorNovo: `PLACA ${placaUpper} - KM: ${kmLimpo || '0'}`,
      })
    }

    const instObj = mapaInstituicoesObj[instituicaoEscolhida] || null
    const credAuto = gerarCredenciaisRecurso(prefixoUpper, instObj)

    const payload = {
      prefixo: prefixoUpper,
      placa: placaUpper,
      veiculo_id: veiculoSalvo.id,
      instituicao_id: instituicaoEscolhida,
      tipo: form.tipo.trim().toUpperCase(),
      estado: form.estado.trim().toUpperCase(),
      cidade: cidadeUpper,
      base_cidade: cidadeUpper,
      km_atual: kmLimpo,
      status: form.status.trim().toUpperCase(),
      possui_app: Boolean(form.possui_app),
    }

    if (editandoId) {
      const { error } = await supabase
        .from('viaturas')
        .update(payload)
        .eq('id', editandoId)

      if (error) {
        setErro(`Erro ao atualizar viatura: ${error.message}`)
      } else {
        await registrarAlteracoesEmLote({
          perfil,
          tabela: 'viaturas',
          registroId: editandoId,
          anterior: vtrOriginal,
          novo: payload,
          campos: ['prefixo', 'placa', 'tipo', 'instituicao_id', 'estado', 'cidade', 'status', 'possui_app'],
        })
        cancelarEdicao()
        buscarFrota()
      }
    } else {
      const { data, error } = await supabase
        .from('viaturas')
        .insert(payload)
        .select()
        .single()

      if (error) {
        setErro(`Erro ao cadastrar viatura: ${error.message}`)
      } else {
        if (payload.possui_app) {
          const { data: credRpcData, error: errCred } = await supabase.rpc('upsert_credencial_viatura', {
            p_instituicao_id: instituicaoEscolhida,
            p_viatura_id: data?.id || null,
            p_prefixo: credAuto.loginRecurso,
            p_senha: credAuto.senhaPadrao,
          })

          if (errCred) {
            setErro(`Viatura cadastrada, mas falhou ao gerar acesso: ${errCred.message}`)
          }

          const emailFinal = credRpcData?.email_login || credAuto.emailLogin

          await registrarAuditoria({
            perfil,
            tabela: 'viaturas',
            registroId: data?.id,
            acao: 'CRIACAO',
            campo: 'VIATURA',
            valorNovo: `${payload.prefixo} (${placaUpper}) - KM: ${kmLimpo || '0'} | LOGIN: ${emailFinal}`,
          })

          if (!errCred) {
            setCredencialGerada({
              prefixo: credAuto.loginRecurso,
              emailLogin: emailFinal,
              senhaInicial: credAuto.senhaPadrao,
            })
            setCopiado(false)
            setForm(FORM_INICIAL)
          }
        } else {
          await registrarAuditoria({
            perfil,
            tabela: 'viaturas',
            registroId: data?.id,
            acao: 'CRIACAO',
            campo: 'VIATURA',
            valorNovo: `${payload.prefixo} (${placaUpper}) - RECURSO EXTERNO SEM APP`,
          })
          setForm(FORM_INICIAL)
        }
        buscarFrota()
      }
    }

    setSalvando(false)
  }

  function abrirModalSenha(vtr) {
    const instObj = mapaInstituicoesObj[vtr.instituicao_id] || null
    const padrao = gerarCredenciaisRecurso(vtr.prefixo, instObj).senhaPadrao
    setVtrSenhaAlvo(vtr)
    setNovaSenhaRecurso(padrao)
    setErroSenha('')
  }

  async function handleSalvarNovaSenha(e) {
    e.preventDefault()
    if (!vtrSenhaAlvo) return
    const senhaLimpa = novaSenhaRecurso.trim()
    if (senhaLimpa.length < 6) {
      setErroSenha('A senha deve ter pelo menos 6 caracteres.')
      return
    }

    setSalvandoSenha(true)
    setErroSenha('')

    const instituicaoAlvoId = vtrSenhaAlvo.instituicao_id || perfil?.instituicao_id || null
    const instObj = mapaInstituicoesObj[instituicaoAlvoId] || null
    const cred = gerarCredenciaisRecurso(vtrSenhaAlvo.prefixo, instObj)

    const { error: errRpc } = await supabase.rpc('alterar_senha_viatura', {
      p_instituicao_id: instituicaoAlvoId,
      p_viatura_id: vtrSenhaAlvo.id,
      p_prefixo: cred.loginRecurso,
      p_nova_senha: senhaLimpa,
    })

    if (errRpc) {
      setErroSenha(`Erro ao atualizar senha do recurso: ${errRpc.message}`)
      setSalvandoSenha(false)
      return
    }

    await registrarAuditoria({
      perfil,
      tabela: 'viaturas',
      registroId: vtrSenhaAlvo.id,
      acao: 'EDICAO',
      campo: `SENHA_RECURSO_${cred.loginRecurso}`,
      valorAnterior: 'SENHA_ANTERIOR',
      valorNovo: senhaLimpa === cred.senhaPadrao ? 'RESET_PADRAO_RECURSO' : 'SENHA_ALTERADA_GESTOR',
    })

    setSalvandoSenha(false)
    setVtrSenhaAlvo(null)
    setNovaSenhaRecurso('')
  }

  function copiarCredencialTexto(texto) {
    if (!texto) return
    navigator.clipboard?.writeText(texto)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  async function handleExcluir(vtr) {
    if (!podeGerirEstruturaFrota) return
    const placaAtual = vtr.veiculo?.placa || vtr.placa
    const confirmou = window.confirm(
      `Deseja remover a viatura ${vtr.prefixo} (${placaAtual})? O histórico de KM da placa será preservado.`
    )
    if (!confirmou) return

    const { error } = await supabase.from('viaturas').delete().eq('id', vtr.id)
    if (error) {
      alert(`Não foi possível remover (pode estar vinculada a ocorrências): ${error.message}`)
    } else {
      await registrarAuditoria({
        perfil,
        tabela: 'viaturas',
        registroId: vtr.id,
        acao: 'EXCLUSAO',
        campo: 'VIATURA',
        valorAnterior: `${vtr.prefixo} (${placaAtual})`,
      })
      buscarFrota()
    }
  }

  function corStatus(status) {
    if (status === 'DISPONIVEL' || status === 'QTI BASE QAP')
      return 'bg-qth-green/20 text-green-400 border-qth-green/50'
    if (
      status === 'BAIXADA' ||
      status === 'INTERCORRENCIA' ||
      status === 'SEM CONDICOES' ||
      status === 'QTI BASE SEM CONDICOES'
    )
      return 'bg-qth-red/20 text-red-400 border-qth-red/50'
    return 'bg-qth-yellow/20 text-yellow-300 border-qth-yellow/50'
  }

  const credModalSenha = vtrSenhaAlvo
    ? gerarCredenciaisRecurso(vtrSenhaAlvo.prefixo, mapaInstituicoesObj[vtrSenhaAlvo.instituicao_id])
    : null

  return (
    <div className="space-y-4">
      {isRadioOperador && !podeGerirEstruturaFrota && (
        <div className="bg-amber-950/30 border border-amber-500/40 text-amber-200 text-xs p-2.5 rounded-lg flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-amber-300" />
          <span>
            Visão operacional do Rádio Operador: ajuste de status da viatura, situação de ocorrência/QTA e tripulação em plantão. Cadastro, exclusão, placa e credenciais são restritos a Coordenadores/Gestores.
          </span>
        </div>
      )}

      {/* Confirmação de Credencial Gerada Automaticamente */}
      {credencialGerada && podeGerirEstruturaFrota && (
        <div className="bg-emerald-950/50 border border-emerald-500/50 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <p className="font-extrabold text-emerald-300 uppercase flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" />
              Acesso do Recurso Criado — {credencialGerada.prefixo}
            </p>
            <p className="text-slate-200">
              E-mail de Login: <strong className="text-white">{credencialGerada.emailLogin}</strong> • Senha Inicial:{' '}
              <strong className="text-qth-yellow">{credencialGerada.senhaInicial}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                copiarCredencialTexto(
                  `E-mail: ${credencialGerada.emailLogin}\nSenha: ${credencialGerada.senhaInicial}`
                )
              }
              className="bg-emerald-700 hover:bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
            >
              {copiado ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiado ? 'COPIADO' : 'COPIAR'}
            </button>
            <button
              type="button"
              onClick={() => setCredencialGerada(null)}
              className="text-slate-400 hover:text-white p-1 cursor-pointer"
              title="Fechar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Formulário de Cadastro / Edição (Estrutura completa para Gestor; Status/App para Rádio quando editando) */}
      {(podeGerirEstruturaFrota || (isRadioOperador && editandoId)) && (
        <form
          onSubmit={handleSalvar}
          className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-extrabold text-qth-orange flex items-center gap-2 uppercase">
              <Truck className="w-4 h-4" />
              {editandoId
                ? `Editando ${form.prefixo}${isRadioOperador && !podeGerirEstruturaFrota ? ' (Operacional)' : ''}`
                : 'Cadastrar Nova Viatura'}
            </h2>
            {editandoId && (
              <button
                type="button"
                onClick={cancelarEdicao}
                className="text-xs text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> CANCELAR
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Prefixo <span className="text-qth-orange">*</span>
              </label>
              <input
                type="text"
                required
                disabled={!podeGerirEstruturaFrota}
                placeholder="EX: USA 01"
                value={form.prefixo}
                onChange={(e) => setForm({ ...form, prefixo: e.target.value.toUpperCase() })}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
              />
            </div>

            <SelectPesquisavel
              label="Placa do Veículo (KM vinculado)"
              opcoes={opcoesPlacas}
              valor={form.placa}
              disabled={!podeGerirEstruturaFrota}
              onChange={handlePlacaChange}
              permiteTextoLivre={true}
              placeholder="SELECIONE OU DIGITE A PLACA"
              required
            />

            <SelectPesquisavel
              label="Tipo"
              opcoes={TIPOS_VTR}
              valor={form.tipo}
              disabled={!podeGerirEstruturaFrota}
              onChange={(val) => setForm({ ...form, tipo: val })}
              required
            />

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Instituição Vinculada <span className="text-qth-orange">*</span>
              </label>
              <select
                required
                disabled={!podeGerirEstruturaFrota}
                value={form.instituicao_id}
                onChange={(e) => setForm({ ...form, instituicao_id: e.target.value })}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
              >
                <option value="">SELECIONE A INSTITUIÇÃO</option>
                {instituicoes.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                KM Atual da Placa
              </label>
              <input
                type="text"
                inputMode="numeric"
                disabled={!podeGerirEstruturaFrota}
                placeholder="EX: 145200"
                value={form.km_atual}
                onChange={(e) =>
                  setForm({ ...form, km_atual: e.target.value.replace(/\D/g, '') })
                }
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-qth-orange uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
              />
            </div>

            <SelectPesquisavel
              label="UF Base"
              opcoes={listaEstados}
              valor={form.estado}
              disabled={!podeGerirEstruturaFrota}
              onChange={(val) => setForm({ ...form, estado: val, cidade: '' })}
              required
            />

            <SelectPesquisavel
              label="Cidade Base (Aceita Distrito)"
              opcoes={listaCidades}
              valor={form.cidade}
              disabled={!podeGerirEstruturaFrota}
              onChange={(val) => setForm({ ...form, cidade: val })}
              permiteTextoLivre={true}
              placeholder="EX: UMUARAMA OU LOVAT"
              required
            />

            <SelectPesquisavel
              label="Status Operacional"
              opcoes={STATUS_VTR}
              valor={form.status}
              onChange={(val) => setForm({ ...form, status: val })}
              required
            />

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between gap-3 bg-qth-bg/60 border border-slate-700/70 rounded-lg px-3 py-2">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.possui_app)}
                  onChange={(e) => setForm({ ...form, possui_app: e.target.checked })}
                  className="rounded border-slate-500 text-qth-orange focus:ring-qth-orange"
                />
                <span>Recurso possui aplicativo QTH Logs (desmarque para recurso externo manual)</span>
              </label>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-600 uppercase">
                {form.possui_app ? 'COM APP' : 'EXT (SEM APP)'}
              </span>
            </div>

            {!editandoId && podeGerirEstruturaFrota && form.possui_app && previaCredencial.emailLogin && (
              <div className="sm:col-span-2 lg:col-span-4 bg-qth-bg/70 border border-slate-700/80 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-300">
                  <strong className="text-qth-orange">E-MAIL DE LOGIN DO RECURSO:</strong>{' '}
                  {previaCredencial.emailLogin}
                </span>
                <span className="text-slate-300">
                  <strong className="text-qth-yellow">SENHA INICIAL PADRÃO:</strong>{' '}
                  {previaCredencial.senhaPadrao}
                </span>
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
              <button
                type="submit"
                disabled={salvando}
                className="w-full sm:w-auto bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-bold py-2 px-5 rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                {editandoId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {salvando ? 'SALVANDO...' : editandoId ? 'SALVAR ALTERAÇÕES' : 'CADASTRAR VIATURA'}
              </button>
            </div>
          </div>

          {erro && (
            <p className="text-xs text-red-400 bg-qth-red/15 border border-qth-red/40 p-2 rounded-lg">
              {erro}
            </p>
          )}
        </form>
      )}

      {/* Pesquisa Global e Filtros da Aba FROTA */}
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={buscaTexto}
              onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
              placeholder="PESQUISAR POR PREFIXO, PLACA, INSTITUIÇÃO, CIDADE, UF, TIPO OU KM..."
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg pl-9 pr-8 py-2 text-xs font-semibold text-white placeholder-slate-500 uppercase focus:outline-none focus:border-qth-orange"
            />
            {buscaTexto && (
              <button
                type="button"
                onClick={() => setBuscaTexto('')}
                className="text-slate-400 hover:text-white absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                title="Limpar pesquisa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-300 bg-qth-bg/80 border border-slate-700 px-2.5 py-1.5 rounded-lg">
              {viaturasFiltradas.length} DE {viaturas.length}
            </span>
            {temFiltroAtivo && (
              <button
                type="button"
                onClick={limparFiltros}
                className="bg-slate-800 hover:bg-slate-700 text-qth-orange border border-slate-600 font-bold px-2.5 py-1.5 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                LIMPAR FILTROS
              </button>
            )}
          </div>
        </div>

        {/* Chips Rápidos de Status */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'TODOS', label: 'TODAS' },
            { id: 'LIVRES', label: 'LIVRES / QAP' },
            { id: 'ATENDIMENTO', label: 'EM ATENDIMENTO' },
            { id: 'INDISPONIVEIS', label: 'INDISPONÍVEIS / BAIXADAS' },
          ].map((chip) => {
            const ativo = chipGrupo === chip.id
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setChipGrupo(chip.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors border ${ativo
                    ? 'bg-qth-orange text-white border-qth-orange'
                    : 'bg-qth-bg/70 text-slate-300 border-slate-700 hover:border-slate-500'
                  }`}
              >
                {chip.label}
              </button>
            )
          })}
        </div>

        {/* Filtros Específicos */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <FiltroMultiSelecao
            label="Status"
            opcoes={STATUS_VTR}
            valores={filtroStatuses}
            onChange={setFiltroStatuses}
            placeholderVazio="TODOS"
          />

          <FiltroMultiSelecao
            label="Tipo"
            opcoes={TIPOS_VTR}
            valores={filtroTipos}
            onChange={setFiltroTipos}
            placeholderVazio="TODOS"
          />

          <FiltroMultiSelecao
            label="Instituição"
            opcoes={opcoesInstituicoesFiltro}
            valores={filtroInstituicoes}
            onChange={setFiltroInstituicoes}
            placeholderVazio="TODAS"
          />

          <FiltroMultiSelecao
            label="Cidade / Base"
            opcoes={opcoesCidadesFiltro}
            valores={filtroCidades}
            onChange={setFiltroCidades}
            placeholderVazio="TODAS"
          />

          <FiltroMultiSelecao
            label="UF"
            opcoes={opcoesEstadosFiltro}
            valores={filtroEstados}
            onChange={setFiltroEstados}
            placeholderVazio="TODAS"
          />

          <FiltroMultiSelecao
            label="Vínculo de Placa"
            opcoes={['COM PLACA VINCULADA', 'SEM PLACA VINCULADA']}
            valores={filtroVinculosPlaca}
            onChange={setFiltroVinculosPlaca}
            placeholderVazio="TODAS"
          />
        </div>
      </div>

      {/* Lista de Viaturas */}
      {carregando ? (
        <p className="text-xs text-slate-400 text-center py-6">CARREGANDO FROTA...</p>
      ) : viaturasFiltradas.length === 0 ? (
        <div className="py-6 text-center space-y-2">
          <p className="text-xs text-slate-400">
            NENHUMA VIATURA ENCONTRADA COM OS FILTROS ATUAIS.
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {viaturasFiltradas.map((vtr) => {
            const placaExibicao = vtr.veiculo?.placa || vtr.placa || 'S/P'
            const kmExibicao = vtr.veiculo?.km_atual || vtr.km_atual || '0'
            const infoOp = obterInfoOperacionalVtr(vtr)

            return (
              <div
                key={vtr.id}
                className="bg-qth-card border border-slate-700/70 rounded-xl p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-base font-extrabold text-white">{vtr.prefixo}</span>
                        {vtr.tipo && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200">
                            {vtr.tipo}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded border flex items-center gap-1 ${
                            infoOp.comApp
                              ? 'bg-sky-900/50 text-sky-300 border-sky-500/40'
                              : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                          }`}
                        >
                          <Building2 className="w-2.5 h-2.5" />
                          {infoOp.origemLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        PLACA: <strong className="text-slate-200">{placaExibicao}</strong> • {vtr.cidade || vtr.base_cidade} - {vtr.estado}
                      </p>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 uppercase ${infoOp.badgeClass}`}
                    >
                      {infoOp.statusExibicao}
                    </span>
                  </div>

                  {infoOp.comApp && infoOp.tripulantes.length > 0 && (
                    <div className="bg-qth-bg/75 border border-slate-700/70 rounded-lg px-2.5 py-1.5 space-y-0.5">
                      <p className="text-[9px] font-extrabold text-qth-orange uppercase flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        Tripulação do Plantão
                      </p>
                      <p className="text-[10px] text-slate-200 leading-snug">
                        {infoOp.tripulantes.join(' • ')}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-700/60">
                  <div className="flex items-center gap-1.5 text-xs text-qth-yellow font-bold">
                    <Gauge className="w-4 h-4" />
                    <span>KM: {kmExibicao}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isRadioOperador && !podeGerirEstruturaFrota && (
                      <select
                        value={String(vtr.status || 'DISPONIVEL').toUpperCase()}
                        onChange={(e) => handleAlterarStatusRapidoRadio(vtr, e.target.value)}
                        className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[10px] font-bold text-white uppercase focus:outline-none focus:border-qth-orange cursor-pointer"
                        title="Alterar status operacional"
                      >
                        {STATUS_VTR.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    )}

                    {podeGerirSenha && infoOp.comApp && (
                      <button
                        type="button"
                        onClick={() => abrirModalSenha(vtr)}
                        className="p-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black transition-colors cursor-pointer"
                        title="Alterar ou Redefinir Senha do Recurso"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {podeEditarStatusOperacional && (
                      <button
                        type="button"
                        onClick={() => iniciarEdicao(vtr)}
                        className="p-1.5 rounded-lg bg-qth-blue/20 hover:bg-qth-blue text-blue-300 hover:text-white transition-colors cursor-pointer"
                        title={
                          podeGerirEstruturaFrota
                            ? 'Trocar Placa / Editar KM / Status / Instituição'
                            : 'Ajustar Status Operacional / Recurso Externo'
                        }
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {podeGerirEstruturaFrota && (
                      <button
                        type="button"
                        onClick={() => handleExcluir(vtr)}
                        className="p-1.5 rounded-lg bg-qth-red/20 hover:bg-qth-red text-red-300 hover:text-white transition-colors cursor-pointer"
                        title="Remover Viatura"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal para Alterar ou Redefinir Senha do Recurso (Coordenadores / Gestores) */}
      {vtrSenhaAlvo && credModalSenha && podeGerirSenha && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSalvarNovaSenha}
            className="bg-qth-card border border-slate-600 rounded-xl p-4 w-full max-w-md space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" />
                Acesso do Recurso — {vtrSenhaAlvo.prefixo}
              </h3>
              <button
                type="button"
                onClick={() => setVtrSenhaAlvo(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 break-all">
              E-mail de Login: <strong className="text-white">{credModalSenha.emailLogin}</strong>
            </p>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Nova Senha do Recurso
              </label>
              <input
                type="text"
                value={novaSenhaRecurso}
                onChange={(e) => setNovaSenhaRecurso(e.target.value)}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-qth-orange"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNovaSenhaRecurso(credModalSenha.senhaPadrao)}
                className="text-[11px] font-bold text-qth-yellow hover:underline cursor-pointer"
              >
                RESTAURAR PADRÃO ({credModalSenha.senhaPadrao})
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVtrSenhaAlvo(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-bold cursor-pointer"
                >
                  CANCELAR
                </button>
                <button
                  type="submit"
                  disabled={salvandoSenha}
                  className="px-3 py-1.5 rounded-lg bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {salvandoSenha ? 'SALVANDO...' : 'SALVAR SENHA'}
                </button>
              </div>
            </div>

            {erroSenha && (
              <p className="text-xs text-red-400 bg-qth-red/15 border border-qth-red/40 p-2 rounded-lg">
                {erroSenha}
              </p>
            )}
          </form>
        </div>
      )}
    </div>
  )
}
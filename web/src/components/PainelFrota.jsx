import { useEffect, useState, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { registrarAuditoria, registrarAlteracoesEmLote } from '../lib/auditoria'
import {
  exportarRelatorioInternoCsv,
  exportarRelatorioInternoExcel,
  exportarRelatorioInternoWord,
  exportarRelatorioInternoPdfImpressao,
} from '../utils/exportadoresRelatoriosInternos'
import {
  baixarModeloXlsxImportacao,
  lerEValidarArquivoXlsxMassa,
} from '../utils/importacaoXlsxMassa'
import { criarItensTriagemImportacao } from '../utils/triagemImportacaoMassa'
import TriagemImportacaoMassa from './TriagemImportacaoMassa'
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
  Power,
  Share2,
  Navigation,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Printer,
  Calendar,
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
  modo_vinculo: 'PROPRIA', // 'PROPRIA' | 'EXTERNO'
  instituicao_id: '',
  instituicao_destino_externo_id: '',
  base_id: '',
  estado: '',
  cidade: '',
  km_atual: '',
  status: '',
  possui_app: true,
  compartilhado_pool: false,
  ativo: true,
}

function formatarNomeRegional(reg) {
  if (!reg) return ''
  const sede = String(reg.municipio_sede || '').trim().toUpperCase()
  const baseLabel = (reg.codigo ? `${reg.codigo} • ` : '') + String(reg.nome || '').trim().toUpperCase()
  return sede ? `${baseLabel} (SEDE: ${sede})` : baseLabel
}

function parseCoordNum(val) {
  if (val === null || val === undefined) return null
  const limpa = String(val).trim().replace(',', '.')
  if (!limpa) return null
  const num = Number(limpa)
  return Number.isFinite(num) ? num : null
}

function calcularDistanciaKm(lat1, lon1, lat2, lon2) {
  const cLat1 = parseCoordNum(lat1)
  const cLon1 = parseCoordNum(lon1)
  const cLat2 = parseCoordNum(lat2)
  const cLon2 = parseCoordNum(lon2)
  if (cLat1 === null || cLon1 === null || cLat2 === null || cLon2 === null) {
    return null
  }
  const toRad = (deg) => (deg * Math.PI) / 180
  const R = 6371
  const dLat = toRad(cLat2 - cLat1)
  const dLon = toRad(cLon2 - cLon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(cLat1)) *
      Math.cos(toRad(cLat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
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

function extrairChaveDataIso(vtr) {
  const raw = vtr?.atualizado_em || vtr?.criado_em || ''
  if (!raw) return ''
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export default function PainelFrota({ perfil }) {
  const [viaturas, setViaturas] = useState([])
  const [veiculos, setVeiculos] = useState([])
  const [instituicoes, setInstituicoes] = useState([])
  const [regionais, setRegionais] = useState([])
  const [basesOperacionais, setBasesOperacionais] = useState([])
  const [plantoesAtivos, setPlantoesAtivos] = useState([])
  const [empenhosAtivos, setEmpenhosAtivos] = useState([])
  const [ocorrenciasMap, setOcorrenciasMap] = useState({})
  const [carregando, setCarregando] = useState(true)
  const [form, setForm] = useState(FORM_INICIAL)
  const [editandoId, setEditandoId] = useState(null)
  const [vtrOriginal, setVtrOriginal] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [statusRapidoEmAndamentoId, setStatusRapidoEmAndamentoId] = useState(null)
  const [erro, setErro] = useState('')
  const [credencialGerada, setCredencialGerada] = useState(null)
  const [copiado, setCopiado] = useState(false)

  // Modal de alteração/redefinição de senha por coordenador ou gestor
  const [vtrSenhaAlvo, setVtrSenhaAlvo] = useState(null)
  const [novaSenhaRecurso, setNovaSenhaRecurso] = useState('')
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const [erroSenha, setErroSenha] = useState('')

  // Pesquisa global, filtros, datas e proximidade da aba FROTA
  const [buscaTexto, setBuscaTexto] = useState('')
  const [chipGrupo, setChipGrupo] = useState('TODOS')
  const [escopoPool, setEscopoPool] = useState('UF') // 'UF' | 'REGIONAL' | 'SEDE'
  const [modoProximidade, setModoProximidade] = useState('NENHUM') // 'NENHUM' | 'SEDE' | 'ALVO'
  const [latAlvo, setLatAlvo] = useState('')
  const [lngAlvo, setLngAlvo] = useState('')
  const [dataUnica, setDataUnica] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [filtroStatuses, setFiltroStatuses] = useState([])
  const [filtroTipos, setFiltroTipos] = useState([])
  const [filtroInstituicoes, setFiltroInstituicoes] = useState([])
  const [filtroRegionais, setFiltroRegionais] = useState([])
  const [filtroBases, setFiltroBases] = useState([])
  const [filtroCidades, setFiltroCidades] = useState([])
  const [filtroEstados, setFiltroEstados] = useState([])
  const [filtroVinculosPlaca, setFiltroVinculosPlaca] = useState([])

  // Exportação interna, importação em massa .xlsx e fila de triagem
  const [exportandoFormato, setExportandoFormato] = useState('')
  const [mensagemRelatorio, setMensagemRelatorio] = useState('')
  const [previsaoImportacao, setPrevisaoImportacao] = useState(null)
  const [itensTriagemFrota, setItensTriagemFrota] = useState([])
  const [importandoMassa, setImportandoMassa] = useState(false)

  const isMaster = Boolean(perfil?.is_platform_owner)
  const cargoUpper = String(perfil?.cargo || perfil?.role || '').toUpperCase()
  const isRadioOperador =
    cargoUpper.includes('RADIO') && !cargoUpper.includes('COORD') && !cargoUpper.includes('GEST')
  const podeGerirEstruturaFrota = useMemo(() => {
    if (isMaster) return true
    if (!cargoUpper) return true
    return cargoUpper.includes('COORD') || cargoUpper.includes('GEST') || cargoUpper.includes('ADMIN')
  }, [isMaster, cargoUpper])

  const podeGerirSenha = podeGerirEstruturaFrota
  const podeEditarStatusOperacional = podeGerirEstruturaFrota || isRadioOperador

  const instituicaoContextoFrotaId = useMemo(
    () => (isMaster ? form.instituicao_id || instituicoes[0]?.id || null : perfil?.instituicao_id || null),
    [isMaster, form.instituicao_id, instituicoes, perfil?.instituicao_id]
  )

  const instituicoesOpcoesForm = useMemo(() => {
    if (isMaster) return instituicoes
    if (perfil?.instituicao_id) {
      return instituicoes.filter((i) => i.id === perfil.instituicao_id)
    }
    return []
  }, [isMaster, instituicoes, perfil?.instituicao_id])

  const instituicaoEfetivaFormId = useMemo(() => {
    if (form.modo_vinculo === 'EXTERNO') {
      return isMaster ? form.instituicao_destino_externo_id : perfil?.instituicao_id || ''
    }
    return form.instituicao_id || (!isMaster ? perfil?.instituicao_id || '' : '')
  }, [form.modo_vinculo, form.instituicao_id, form.instituicao_destino_externo_id, isMaster, perfil?.instituicao_id])

  const instituicaoSelecionadaObj = useMemo(
    () => instituicoes.find((i) => i.id === instituicaoEfetivaFormId) || null,
    [instituicoes, instituicaoEfetivaFormId]
  )

  const basesDisponiveisForm = useMemo(() => {
    return basesOperacionais.filter((b) => {
      if (b.ativa === false && b.id !== form.base_id) return false
      if (instituicaoEfetivaFormId && b.instituicao_id !== instituicaoEfetivaFormId) return false
      return true
    })
  }, [basesOperacionais, instituicaoEfetivaFormId, form.base_id])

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

  const mapaRegionaisObj = useMemo(() => {
    const map = {}
    for (const reg of regionais) {
      map[reg.id] = reg
    }
    return map
  }, [regionais])

  const mapaBases = useMemo(() => {
    const map = {}
    for (const b of basesOperacionais) {
      map[b.id] = b
    }
    return map
  }, [basesOperacionais])

  const regionalInstituicaoUsuario = useMemo(() => {
    const instUsr = perfil?.instituicao_id ? mapaInstituicoesObj[perfil.instituicao_id] : null
    if (instUsr?.regional_saude_id && mapaRegionaisObj[instUsr.regional_saude_id]) {
      return mapaRegionaisObj[instUsr.regional_saude_id]
    }
    const ufUsr = String(instUsr?.uf || '').trim().toUpperCase()
    const cidUsr = String(instUsr?.municipio || '').trim().toUpperCase()
    if (ufUsr && cidUsr) {
      const encontrada = regionais.find(
        (r) =>
          String(r.uf || '').trim().toUpperCase() === ufUsr &&
          Array.isArray(r.municipios) &&
          r.municipios.some((m) => String(m || '').trim().toUpperCase() === cidUsr)
      )
      if (encontrada) return encontrada
    }
    return null
  }, [perfil?.instituicao_id, mapaInstituicoesObj, mapaRegionaisObj, regionais])

  const pontoReferenciaProximidade = useMemo(() => {
    if (modoProximidade === 'ALVO') {
      const lat = parseCoordNum(latAlvo)
      const lng = parseCoordNum(lngAlvo)
      if (lat !== null && lng !== null) {
        return { lat, lng, label: `ALVO (${lat.toFixed(4)}, ${lng.toFixed(4)})` }
      }
      return null
    }
    if (modoProximidade === 'SEDE') {
      const sedeNome = String(regionalInstituicaoUsuario?.municipio_sede || '')
        .trim()
        .toUpperCase()
      const ufReg = String(regionalInstituicaoUsuario?.uf || '').trim().toUpperCase()
      const baseSede = basesOperacionais.find((b) => {
        const lat = parseCoordNum(b.latitude)
        const lng = parseCoordNum(b.longitude)
        if (lat === null || lng === null) return false
        const mesmaUf = !ufReg || String(b.uf || '').trim().toUpperCase() === ufReg
        const mesmaCid = !sedeNome || String(b.cidade || '').trim().toUpperCase() === sedeNome
        return mesmaUf && mesmaCid
      })
      if (baseSede) {
        return {
          lat: parseCoordNum(baseSede.latitude),
          lng: parseCoordNum(baseSede.longitude),
          label: `SEDE ${baseSede.nome}`,
        }
      }
    }
    return null
  }, [modoProximidade, latAlvo, lngAlvo, regionalInstituicaoUsuario, basesOperacionais])

  function resolverRegionalVtr(vtr) {
    const baseObj = vtr?.base_id ? mapaBases[vtr.base_id] : null
    const instObj = vtr?.instituicao_id ? mapaInstituicoesObj[vtr.instituicao_id] : null
    const regIdExplicito = baseObj?.regional_saude_id || instObj?.regional_saude_id || null
    if (regIdExplicito && mapaRegionaisObj[regIdExplicito]) {
      return mapaRegionaisObj[regIdExplicito]
    }

    const ufVtr = String(baseObj?.uf || vtr?.estado || instObj?.uf || '').trim().toUpperCase()
    const cidVtr = String(baseObj?.cidade || vtr?.cidade || vtr?.base_cidade || '')
      .trim()
      .toUpperCase()

    if (ufVtr && cidVtr) {
      const regPorMunicipio = regionais.find(
        (r) =>
          String(r.uf || '').trim().toUpperCase() === ufVtr &&
          Array.isArray(r.municipios) &&
          r.municipios.some((m) => String(m || '').trim().toUpperCase() === cidVtr)
      )
      if (regPorMunicipio) return regPorMunicipio
    }
    return null
  }

  const opcoesInstituicoesFiltro = useMemo(
    () => instituicoes.map((inst) => (inst.sigla || inst.nome || '').toUpperCase()).filter(Boolean).sort(),
    [instituicoes]
  )

  const opcoesRegionaisFiltro = useMemo(
    () =>
      Array.from(
        new Set(regionais.map((r) => formatarNomeRegional(r)).filter(Boolean))
      ).sort(),
    [regionais]
  )

  const opcoesBasesFiltro = useMemo(
    () =>
      Array.from(
        new Set(basesOperacionais.map((b) => String(b.nome || '').trim().toUpperCase()).filter(Boolean))
      ).sort(),
    [basesOperacionais]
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
        { event: '*', schema: 'public', table: 'regionais_saude' },
        () => buscarFrota()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bases_operacionais' },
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
      { data: dataRegs },
      { data: dataBases },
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
      supabase.from('regionais_saude').select('*').order('uf', { ascending: true }).order('nome', { ascending: true }),
      supabase.from('bases_operacionais').select('*').order('nome', { ascending: true }),
      supabase.from('viatura_plantoes').select('*').eq('status', 'ATIVO'),
      supabase.from('ocorrencia_viaturas').select('*'),
      supabase.from('ocorrencias').select('id, numero_ocorrencia, status_ocorrencia'),
    ])

    if (!errVtrs && dataVtrs) setViaturas(dataVtrs)
    if (dataVecs) setVeiculos(dataVecs)
    if (dataInsts) setInstituicoes(dataInsts)
    if (dataRegs) setRegionais(dataRegs)
    if (dataBases) setBasesOperacionais(dataBases)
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

  function classificarCategoriaFrota(vtr) {
    const ehExterno = Boolean(vtr?.recurso_externo)
    if (ehExterno) return 'EXTERNO'

    const instUsuario = perfil?.instituicao_id || null
    const ehPropria = Boolean(instUsuario && vtr?.instituicao_id === instUsuario)

    if (!ehPropria && Boolean(vtr?.compartilhado_pool)) {
      return 'POOL'
    }
    return 'PROPRIA'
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
    const baseObj = vtr.base_id ? mapaBases[vtr.base_id] : null
    const baseNome = String(baseObj?.nome || vtr.base_nome || '').trim().toUpperCase()
    const regObj = resolverRegionalVtr(vtr)
    const regionalNome = regObj ? formatarNomeRegional(regObj) : ''

    const distanciaKm = pontoReferenciaProximidade && baseObj
      ? calcularDistanciaKm(
          pontoReferenciaProximidade.lat,
          pontoReferenciaProximidade.lng,
          baseObj.latitude,
          baseObj.longitude
        )
      : null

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
        baseNome,
        regionalNome,
        distanciaKm,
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
        baseNome,
        regionalNome,
        distanciaKm,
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
        baseNome,
        regionalNome,
        distanciaKm,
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
      baseNome,
      regionalNome,
      distanciaKm,
      ocLabel: vinculo?.numeroOcorrencia || '',
      statusExibicao: vinculo?.numeroOcorrencia ? `${statusUnico} • ${vinculo.numeroOcorrencia}` : statusUnico,
      badgeClass: corStatus(statusBase),
      tripulantes,
    }
  }

  const temFiltroAtivo =
    buscaTexto.trim() !== '' ||
    chipGrupo !== 'TODOS' ||
    escopoPool !== 'UF' ||
    modoProximidade !== 'NENHUM' ||
    dataUnica !== '' ||
    dataInicio !== '' ||
    dataFim !== '' ||
    filtroStatuses.length > 0 ||
    filtroTipos.length > 0 ||
    filtroInstituicoes.length > 0 ||
    filtroRegionais.length > 0 ||
    filtroBases.length > 0 ||
    filtroCidades.length > 0 ||
    filtroEstados.length > 0 ||
    filtroVinculosPlaca.length > 0

  function limparFiltros() {
    setBuscaTexto('')
    setChipGrupo('TODOS')
    setEscopoPool('UF')
    setModoProximidade('NENHUM')
    setLatAlvo('')
    setLngAlvo('')
    setDataUnica('')
    setDataInicio('')
    setDataFim('')
    setFiltroStatuses([])
    setFiltroTipos([])
    setFiltroInstituicoes([])
    setFiltroRegionais([])
    setFiltroBases([])
    setFiltroCidades([])
    setFiltroEstados([])
    setFiltroVinculosPlaca([])
  }

  function ordenarPorProximidadeSeAtivo(lista) {
    if (!pontoReferenciaProximidade) return lista
    return [...lista].sort((a, b) => {
      const baseA = a.base_id ? mapaBases[a.base_id] : null
      const baseB = b.base_id ? mapaBases[b.base_id] : null
      const distA = baseA
        ? calcularDistanciaKm(
            pontoReferenciaProximidade.lat,
            pontoReferenciaProximidade.lng,
            baseA.latitude,
            baseA.longitude
          )
        : null
      const distB = baseB
        ? calcularDistanciaKm(
            pontoReferenciaProximidade.lat,
            pontoReferenciaProximidade.lng,
            baseB.latitude,
            baseB.longitude
          )
        : null

      if (distA !== null && distB !== null) return distA - distB
      if (distA !== null) return -1
      if (distB !== null) return 1
      return String(a.prefixo || '').localeCompare(String(b.prefixo || ''))
    })
  }

  const viaturasFiltradas = useMemo(() => {
    const termo = buscaTexto.trim().toUpperCase()

    return viaturas.filter((vtr) => {
      const prefixo = (vtr.prefixo || '').toUpperCase()
      const placaReal = (vtr.veiculo?.placa || vtr.placa || '').toUpperCase()
      const kmReal = String(vtr.veiculo?.km_atual ?? vtr.km_atual ?? '').toUpperCase()
      const tipo = (vtr.tipo || '').toUpperCase()
      const nomeInst = (mapaInstituicoes[vtr.instituicao_id] || '').toUpperCase()
      const baseObj = vtr.base_id ? mapaBases[vtr.base_id] : null
      const nomeBase = String(baseObj?.nome || vtr.base_nome || '').trim().toUpperCase()
      const regObj = resolverRegionalVtr(vtr)
      const nomeRegional = regObj ? formatarNomeRegional(regObj).toUpperCase() : ''
      const cidade = (baseObj?.cidade || vtr.cidade || vtr.base_cidade || '').toUpperCase()
      const estado = (baseObj?.uf || vtr.estado || '').toUpperCase()
      const status = (vtr.status || '').toUpperCase()
      const dataVtrIso = extrairChaveDataIso(vtr)

      if (dataUnica && dataVtrIso !== dataUnica) return false
      if (dataInicio && (!dataVtrIso || dataVtrIso < dataInicio)) return false
      if (dataFim && (!dataVtrIso || dataVtrIso > dataFim)) return false

      if (termo) {
        const match =
          prefixo.includes(termo) ||
          placaReal.includes(termo) ||
          nomeInst.includes(termo) ||
          nomeBase.includes(termo) ||
          nomeRegional.includes(termo) ||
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
      if (filtroRegionais.length > 0 && !filtroRegionais.includes(nomeRegional)) return false
      if (filtroBases.length > 0 && !filtroBases.includes(nomeBase)) return false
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
    dataUnica,
    dataInicio,
    dataFim,
    filtroStatuses,
    filtroTipos,
    filtroInstituicoes,
    filtroRegionais,
    filtroBases,
    filtroCidades,
    filtroEstados,
    filtroVinculosPlaca,
    mapaInstituicoes,
    mapaBases,
    mapaInstituicoesObj,
    mapaRegionaisObj,
    regionais,
  ])

  const gruposFrotaFiltrados = useMemo(() => {
    const proprias = []
    const externas = []
    const poolBase = []

    for (const vtr of viaturasFiltradas) {
      const cat = classificarCategoriaFrota(vtr)
      if (cat === 'EXTERNO') externas.push(vtr)
      else if (cat === 'POOL') poolBase.push(vtr)
      else proprias.push(vtr)
    }

    const poolFiltrada = poolBase.filter((vtr) => {
      if (escopoPool === 'UF') return true

      const regVtr = resolverRegionalVtr(vtr)
      const baseObj = vtr.base_id ? mapaBases[vtr.base_id] : null
      const cidVtr = String(baseObj?.cidade || vtr.cidade || vtr.base_cidade || '')
        .trim()
        .toUpperCase()

      if (escopoPool === 'REGIONAL') {
        if (!regionalInstituicaoUsuario) return true
        return Boolean(regVtr && regVtr.id === regionalInstituicaoUsuario.id)
      }

      if (escopoPool === 'SEDE') {
        const sedeAlvo = String(regionalInstituicaoUsuario?.municipio_sede || '')
          .trim()
          .toUpperCase()
        if (!sedeAlvo) return true
        const mesmaReg = !regionalInstituicaoUsuario || (regVtr && regVtr.id === regionalInstituicaoUsuario.id)
        return Boolean(mesmaReg && cidVtr === sedeAlvo)
      }

      return true
    })

    return {
      proprias: ordenarPorProximidadeSeAtivo(proprias),
      externas: ordenarPorProximidadeSeAtivo(externas),
      pool: ordenarPorProximidadeSeAtivo(poolFiltrada),
    }
  }, [
    viaturasFiltradas,
    perfil?.instituicao_id,
    escopoPool,
    regionalInstituicaoUsuario,
    mapaBases,
    mapaInstituicoesObj,
    mapaRegionaisObj,
    regionais,
    pontoReferenciaProximidade,
  ])

  const filtrosResumoTexto = useMemo(() => {
    const partes = []
    if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
    if (chipGrupo !== 'TODOS') partes.push(`Grupo=${chipGrupo}`)
    if (dataUnica) partes.push(`Data=${dataUnica}`)
    if (dataInicio || dataFim) partes.push(`Período=${dataInicio || 'Início'} a ${dataFim || 'Fim'}`)
    if (filtroStatuses.length > 0) partes.push(`Status=${filtroStatuses.join(', ')}`)
    if (filtroTipos.length > 0) partes.push(`Tipo=${filtroTipos.join(', ')}`)
    if (filtroInstituicoes.length > 0) partes.push(`Instituição=${filtroInstituicoes.join(', ')}`)
    if (filtroRegionais.length > 0) partes.push(`Regional=${filtroRegionais.join(', ')}`)
    if (filtroBases.length > 0) partes.push(`Base=${filtroBases.join(', ')}`)
    if (filtroCidades.length > 0) partes.push(`Cidade=${filtroCidades.join(', ')}`)
    if (filtroEstados.length > 0) partes.push(`UF=${filtroEstados.join(', ')}`)
    if (filtroVinculosPlaca.length > 0) partes.push(`Placa=${filtroVinculosPlaca.join(', ')}`)
    if (escopoPool !== 'UF') partes.push(`EscopoPool=${escopoPool}`)
    if (modoProximidade !== 'NENHUM') partes.push(`Proximidade=${modoProximidade}`)
    return partes.length > 0 ? partes.join(' | ') : 'TODOS OS REGISTROS'
  }, [
    buscaTexto,
    chipGrupo,
    dataUnica,
    dataInicio,
    dataFim,
    filtroStatuses,
    filtroTipos,
    filtroInstituicoes,
    filtroRegionais,
    filtroBases,
    filtroCidades,
    filtroEstados,
    filtroVinculosPlaca,
    escopoPool,
    modoProximidade,
  ])

  const colunasRelatorioFrota = useMemo(
    () => [
      { chave: 'prefixo', rotulo: 'Prefixo' },
      { chave: 'placa', rotulo: 'Placa' },
      { chave: 'tipo', rotulo: 'Tipo' },
      { chave: 'instituicao', rotulo: 'Instituição' },
      { chave: 'base', rotulo: 'Base' },
      { chave: 'cidade_uf', rotulo: 'Cidade / UF' },
      { chave: 'km_atual', rotulo: 'KM Atual' },
      { chave: 'status_operacional', rotulo: 'Status Operacional' },
      { chave: 'ativo', rotulo: 'Ativo' },
      { chave: 'atualizado_em', rotulo: 'Atualizado Em' },
    ],
    []
  )

  const linhasRelatorioFrota = useMemo(() => {
    return viaturasFiltradas.map((vtr) => {
      const infoOp = obterInfoOperacionalVtr(vtr)
      const cidade = vtr.cidade || vtr.base_cidade || ''
      const uf = vtr.estado || ''
      return {
        prefixo: vtr.prefixo || '—',
        placa: vtr.veiculo?.placa || vtr.placa || 'S/P',
        tipo: vtr.tipo || '—',
        instituicao: infoOp.origemLabel || '—',
        base: infoOp.baseNome || '—',
        cidade_uf: [cidade, uf].filter(Boolean).join(' - ') || '—',
        km_atual: vtr.veiculo?.km_atual || vtr.km_atual || '0',
        status_operacional: infoOp.statusExibicao,
        ativo: vtr.ativo !== false ? 'SIM' : 'NÃO',
        atualizado_em: vtr.atualizado_em
          ? new Date(vtr.atualizado_em).toLocaleString('pt-BR')
          : '—',
      }
    })
  }, [viaturasFiltradas, mapaInstituicoes, mapaBases, vinculoPorViatura, plantaoPorViatura, pontoReferenciaProximidade])

  async function handleExportarInterno(formato) {
    setMensagemRelatorio('')
    setExportandoFormato(formato)
    try {
      const params = {
        titulo: 'Relatório Interno de Frota e Viaturas',
        subtitulo: 'Controle operacional e cadastral de viaturas',
        tabelaAuditoria: 'viaturas',
        nomeArquivoBase: 'relatorio-frota-qth',
        nomeAba: 'Frota',
        colunas: colunasRelatorioFrota,
        linhas: linhasRelatorioFrota,
        filtrosResumo: filtrosResumoTexto,
        perfil,
      }
      if (formato === 'CSV') await exportarRelatorioInternoCsv(params)
      else if (formato === 'EXCEL') await exportarRelatorioInternoExcel(params)
      else if (formato === 'WORD') await exportarRelatorioInternoWord(params)
      else if (formato === 'PDF') await exportarRelatorioInternoPdfImpressao(params)
      setMensagemRelatorio(`Relatório ${formato} exportado com ${linhasRelatorioFrota.length} registro(s).`)
    } catch (err) {
      setMensagemRelatorio(`Falha ao exportar ${formato}: ${err?.message || 'Erro inesperado'}`)
    } finally {
      setExportandoFormato('')
    }
  }

  async function handleBaixarModeloFrota() {
    setMensagemRelatorio('')
    try {
      await baixarModeloXlsxImportacao({ escopo: 'frota', perfil })
      setMensagemRelatorio('Planilha modelo (.xlsx) de Frota baixada com validações e regras aplicadas.')
    } catch (err) {
      setMensagemRelatorio(`Erro ao gerar modelo .xlsx: ${err?.message || 'Erro inesperado'}`)
    }
  }

  async function handleSelecionarArquivoXlsxFrota(e) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setMensagemRelatorio('')
    try {
      const resultado = await lerEValidarArquivoXlsxMassa({ escopo: 'frota', arquivo })
      setPrevisaoImportacao(resultado)
      const itensFila = criarItensTriagemImportacao({
        escopo: 'frota',
        erros: resultado?.erros || [],
        instituicaoIdContexto: instituicaoContextoFrotaId,
      })
      setItensTriagemFrota(itensFila)
    } catch (err) {
      setPrevisaoImportacao(null)
      setItensTriagemFrota([])
      setMensagemRelatorio(`Erro ao ler planilha .xlsx: ${err?.message || 'Arquivo inválido'}`)
    }
  }

  async function handleConfirmarImportacaoMassaFrota() {
    if (!previsaoImportacao || previsaoImportacao.validas.length === 0) return
    const instPadraoId = isMaster
      ? form.instituicao_id || instituicoes[0]?.id || null
      : perfil?.instituicao_id || null

    if (!instPadraoId) {
      setMensagemRelatorio('Selecione ou vincule uma instituição antes de confirmar a importação em massa.')
      return
    }

    setImportandoMassa(true)
    setMensagemRelatorio('')
    let inseridos = 0
    let falhas = 0

    for (const item of previsaoImportacao.validas) {
      const d = item.dados
      let veiculoId = null

      if (d.placa) {
        const { data: vecSalvo, error: errVec } = await supabase
          .from('veiculos')
          .upsert(
            {
              placa: d.placa,
              km_atual: d.km_atual || '0',
              atualizado_em: new Date().toISOString(),
            },
            { onConflict: 'placa' }
          )
          .select()
          .single()

        if (errVec || !vecSalvo) {
          falhas += 1
          continue
        }
        veiculoId = vecSalvo.id
      }

      const payloadInsert = {
        prefixo: d.prefixo,
        placa: d.placa,
        veiculo_id: veiculoId,
        instituicao_id: instPadraoId,
        cadastrado_por_instituicao_id: instPadraoId,
        tipo: d.tipo,
        status: d.status,
        estado: d.estado,
        cidade: d.cidade,
        base_cidade: d.cidade,
        km_atual: d.km_atual || '0',
        possui_app: d.recurso_externo ? false : d.possui_app,
        compartilhado_pool: d.recurso_externo ? false : d.compartilhado_pool,
        recurso_externo: d.recurso_externo,
        ativo: d.ativo,
      }

      const { data: vtrCriada, error: errVtr } = await supabase
        .from('viaturas')
        .insert(payloadInsert)
        .select()
        .single()

      if (errVtr) {
        falhas += 1
      } else {
        inseridos += 1
        await registrarAuditoria({
          perfil,
          tabela: 'viaturas',
          registroId: vtrCriada?.id,
          acao: 'IMPORTACAO_XLSX',
          campo: 'VIATURA',
          valorNovo: `${d.prefixo} (${d.placa || 'S/P'}) - ${d.tipo} (${d.cidade}/${d.estado})`,
        })
      }
    }

    setImportandoMassa(false)
    setPrevisaoImportacao(null)
    setItensTriagemFrota([])
    setMensagemRelatorio(`Importação concluída: ${inseridos} viatura(s) cadastrada(s)${falhas > 0 ? `, ${falhas} falha(s)` : ''}.`)
    buscarFrota()
  }

  function handlePlacaChange(novaPlaca) {
    const placaUpper = novaPlaca.trim().toUpperCase()
    const veiculoExistente = veiculos.find((v) => v.placa.toUpperCase() === placaUpper)

    setForm((prev) => ({
      ...prev,
      placa: placaUpper,
      km_atual: veiculoExistente ? veiculoExistente.km_atual || '' : prev.km_atual,
    }))
  }

  function handleBaseChange(novaBaseId) {
    const baseSelecionada = basesOperacionais.find((b) => b.id === novaBaseId)
    if (!baseSelecionada) {
      setForm((prev) => ({ ...prev, base_id: novaBaseId }))
      return
    }
    setForm((prev) => ({
      ...prev,
      base_id: baseSelecionada.id,
      estado: (baseSelecionada.uf || prev.estado || '').toUpperCase(),
      cidade: (baseSelecionada.cidade || prev.cidade || '').toUpperCase(),
    }))
  }

  function iniciarEdicao(vtr) {
    const placaReal = (vtr.veiculo?.placa || vtr.placa || '').toUpperCase()
    const kmReal = vtr.veiculo?.km_atual ?? vtr.km_atual ?? ''
    const ehExterno = Boolean(vtr.recurso_externo)

    setEditandoId(vtr.id)
    setVtrOriginal({ ...vtr, placa: placaReal, km_atual: kmReal })
    setForm({
      prefixo: (vtr.prefixo || '').toUpperCase(),
      placa: placaReal,
      tipo: (vtr.tipo || '').toUpperCase(),
      modo_vinculo: ehExterno ? 'EXTERNO' : 'PROPRIA',
      instituicao_id: ehExterno ? '' : vtr.instituicao_id || '',
      instituicao_destino_externo_id: ehExterno
        ? vtr.cadastrado_por_instituicao_id || vtr.instituicao_id || ''
        : '',
      base_id: vtr.base_id || '',
      estado: (vtr.estado || '').toUpperCase(),
      cidade: (vtr.cidade || vtr.base_cidade || '').toUpperCase(),
      km_atual: kmReal,
      status: (vtr.status || '').toUpperCase(),
      possui_app: ehExterno ? false : isVtrComApp(vtr),
      compartilhado_pool: ehExterno ? false : Boolean(vtr.compartilhado_pool),
      ativo: vtr.ativo !== false,
    })
    setErro('')
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setVtrOriginal(null)
    setForm(FORM_INICIAL)
    setErro('')
  }

  async function handleAlternarAtivoExterno(vtr) {
    if (!podeGerirEstruturaFrota) return
    const novoAtivo = !(vtr.ativo !== false)
    const { error } = await supabase
      .from('viaturas')
      .update({
        ativo: novoAtivo,
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', vtr.id)

    if (error) {
      alert(`Não foi possível atualizar status ativo do recurso: ${error.message}`)
      return
    }

    const resAud = await registrarAuditoria({
      perfil,
      tabela: 'viaturas',
      registroId: vtr.id,
      acao: 'EDICAO',
      campo: 'ativo',
      valorAnterior: String(vtr.ativo !== false),
      valorNovo: String(novoAtivo),
    })
    if (!resAud.ok) {
      alert('Status atualizado, mas houve falha ao registrar a auditoria.')
    }
    buscarFrota()
  }

  async function handleAlterarStatusRapidoRadio(vtr, novoStatus) {
    if (!podeEditarStatusOperacional || !novoStatus) return
    if (statusRapidoEmAndamentoId === vtr.id) return
    const statusLimpo = String(novoStatus).trim().toUpperCase()
    if (statusLimpo === String(vtr.status || '').trim().toUpperCase()) return

    setStatusRapidoEmAndamentoId(vtr.id)
    try {
      const { error } = await supabase
        .from('viaturas')
        .update({
          status: statusLimpo,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', vtr.id)

      if (!error) {
        const resAud = await registrarAuditoria({
          perfil,
          tabela: 'viaturas',
          registroId: vtr.id,
          acao: 'EDICAO',
          campo: 'status',
          valorAnterior: vtr.status || '',
          valorNovo: statusLimpo,
        })
        if (!resAud.ok) {
          alert('Status alterado, porém falhou o registro na trilha de auditoria.')
        }
        buscarFrota()
      }
    } finally {
      setStatusRapidoEmAndamentoId(null)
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
        const resAud = await registrarAlteracoesEmLote({
          perfil,
          tabela: 'viaturas',
          registroId: editandoId,
          anterior: vtrOriginal,
          novo: payloadRadio,
          campos: ['status', 'possui_app'],
        })
        if (!resAud.ok) {
          setErro('Alteração salva, mas houve falha ao gravar auditoria.')
        }
        cancelarEdicao()
        buscarFrota()
      }
      setSalvando(false)
      return
    }

    const ehExterno = form.modo_vinculo === 'EXTERNO'
    let instituicaoEscolhida = null
    let cadastradoPorInstId = null

    if (ehExterno) {
      if (isMaster) {
        instituicaoEscolhida = form.instituicao_destino_externo_id || null
        cadastradoPorInstId = form.instituicao_destino_externo_id || null
        if (!instituicaoEscolhida) {
          setErro('Como usuário master, selecione a Instituição Destino para vincular este recurso EXTERNO.')
          return
        }
      } else {
        instituicaoEscolhida = perfil?.instituicao_id || null
        cadastradoPorInstId = perfil?.instituicao_id || null
        if (!instituicaoEscolhida || !cadastradoPorInstId) {
          setErro('Seu usuário não está vinculado a uma instituição para cadastrar recurso EXTERNO.')
          return
        }
      }
    } else {
      instituicaoEscolhida = isMaster ? form.instituicao_id || null : perfil?.instituicao_id || null
      cadastradoPorInstId = instituicaoEscolhida
      if (!instituicaoEscolhida) {
        setErro('Selecione a Instituição Vinculada para o recurso.')
        return
      }
    }

    setSalvando(true)

    const prefixoUpper = form.prefixo.trim().toUpperCase()
    const placaUpper = form.placa.trim().toUpperCase()
    const kmLimpo = String(form.km_atual || '').replace(/\D/g, '')
    const cidadeUpper = form.cidade.trim().toUpperCase()
    const estadoUpper = form.estado.trim().toUpperCase()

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
    const possuiAppFinal = ehExterno ? false : Boolean(form.possui_app)
    const compartilhadoPoolFinal = ehExterno ? false : Boolean(form.compartilhado_pool)

    const payload = {
      prefixo: prefixoUpper,
      placa: placaUpper,
      veiculo_id: veiculoSalvo.id,
      instituicao_id: instituicaoEscolhida,
      cadastrado_por_instituicao_id: cadastradoPorInstId,
      base_id: form.base_id || null,
      recurso_externo: ehExterno,
      compartilhado_pool: compartilhadoPoolFinal,
      ativo: Boolean(form.ativo),
      tipo: form.tipo.trim().toUpperCase(),
      estado: estadoUpper,
      cidade: cidadeUpper,
      base_cidade: cidadeUpper,
      km_atual: kmLimpo,
      status: form.status.trim().toUpperCase(),
      possui_app: possuiAppFinal,
    }

    if (editandoId) {
      const { error } = await supabase
        .from('viaturas')
        .update(payload)
        .eq('id', editandoId)

      if (error) {
        setErro(`Erro ao atualizar viatura: ${error.message}`)
      } else {
        const resAud = await registrarAlteracoesEmLote({
          perfil,
          tabela: 'viaturas',
          registroId: editandoId,
          anterior: vtrOriginal,
          novo: payload,
          campos: [
            'prefixo',
            'placa',
            'tipo',
            'instituicao_id',
            'cadastrado_por_instituicao_id',
            'base_id',
            'recurso_externo',
            'compartilhado_pool',
            'ativo',
            'estado',
            'cidade',
            'status',
            'possui_app',
          ],
        })
        if (!resAud.ok) {
          setErro('Viatura atualizada, mas houve falha parcial na gravação da auditoria.')
        }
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
            valorNovo: `${payload.prefixo} (${placaUpper}) - ${ehExterno ? 'RECURSO EXTERNO' : 'RECURSO SEM APP'}`,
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

  function renderCardViatura(vtr, categoriaSecao) {
    const placaExibicao = vtr.veiculo?.placa || vtr.placa || 'S/P'
    const kmExibicao = vtr.veiculo?.km_atual || vtr.km_atual || '0'
    const infoOp = obterInfoOperacionalVtr(vtr)
    const isAtivo = vtr.ativo !== false
    const ehExterno = Boolean(vtr.recurso_externo)
    const podeEditarEsteCard = podeEditarStatusOperacional && (isMaster || categoriaSecao !== 'POOL')
    const bloqueadoPorConcorrencia = statusRapidoEmAndamentoId === vtr.id

    return (
      <div
        key={vtr.id}
        className={`bg-qth-card border rounded-xl p-3.5 flex flex-col justify-between gap-3 ${
          isAtivo ? 'border-slate-700/70' : 'border-red-900/50 opacity-75'
        }`}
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
                {infoOp.distanciaKm !== null && (
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                    ~{infoOp.distanciaKm.toFixed(1)} KM
                  </span>
                )}
                {!isAtivo && (
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-qth-red/20 text-red-300 border border-qth-red/50">
                    INATIVA
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                PLACA: <strong className="text-slate-200">{placaExibicao}</strong> •{' '}
                {infoOp.baseNome ? `${infoOp.baseNome} • ` : ''}
                {vtr.cidade || vtr.base_cidade} - {vtr.estado}
              </p>
            </div>

            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 uppercase ${infoOp.badgeClass}`}
            >
              {infoOp.statusExibicao}
            </span>
          </div>

          {infoOp.regionalNome && (
            <p className="text-[10px] text-sky-300/90 font-semibold">
              REGIONAL: {infoOp.regionalNome}
            </p>
          )}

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
            {isRadioOperador && !podeGerirEstruturaFrota && podeEditarEsteCard && (
              <select
                disabled={bloqueadoPorConcorrencia}
                value={String(vtr.status || 'DISPONIVEL').toUpperCase()}
                onChange={(e) => handleAlterarStatusRapidoRadio(vtr, e.target.value)}
                className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[10px] font-bold text-white uppercase focus:outline-none focus:border-qth-orange cursor-pointer disabled:opacity-50"
                title="Alterar status operacional"
              >
                {STATUS_VTR.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            )}

            {ehExterno && podeGerirEstruturaFrota && (
              <button
                type="button"
                onClick={() => handleAlternarAtivoExterno(vtr)}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isAtivo
                    ? 'bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black'
                    : 'bg-qth-green/20 hover:bg-qth-green text-green-300 hover:text-white'
                }`}
                title={
                  isAtivo
                    ? 'Inativar recurso externo (preserva histórico de ocorrências)'
                    : 'Reativar recurso externo'
                }
              >
                <Power className="w-3.5 h-3.5" />
              </button>
            )}

            {podeGerirSenha && infoOp.comApp && podeEditarEsteCard && (
              <button
                type="button"
                onClick={() => abrirModalSenha(vtr)}
                className="p-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black transition-colors cursor-pointer"
                title="Alterar ou Redefinir Senha do Recurso"
              >
                <KeyRound className="w-3.5 h-3.5" />
              </button>
            )}

            {podeEditarEsteCard && (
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

            {podeGerirEstruturaFrota && podeEditarEsteCard && (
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

      {/* Barra de Exportação Interna e Importação em Massa (.xlsx) */}
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-extrabold text-slate-300 uppercase flex items-center gap-1">
            <Download className="w-3.5 h-3.5 text-qth-orange" />
            Exportar ({linhasRelatorioFrota.length}):
          </span>
          <button
            type="button"
            disabled={Boolean(exportandoFormato)}
            onClick={() => handleExportarInterno('CSV')}
            className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5 text-sky-300" />
            CSV
          </button>
          <button
            type="button"
            disabled={Boolean(exportandoFormato)}
            onClick={() => handleExportarInterno('EXCEL')}
            className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
            EXCEL
          </button>
          <button
            type="button"
            disabled={Boolean(exportandoFormato)}
            onClick={() => handleExportarInterno('WORD')}
            className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5 text-blue-300" />
            WORD
          </button>
          <button
            type="button"
            disabled={Boolean(exportandoFormato)}
            onClick={() => handleExportarInterno('PDF')}
            className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5 text-amber-300" />
            PDF / IMPRIMIR
          </button>
        </div>

        {podeGerirEstruturaFrota && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBaixarModeloFrota}
              className="bg-sky-950/70 hover:bg-sky-900 text-sky-200 border border-sky-500/40 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              BAIXAR MODELO .XLSX
            </button>
            <label className="bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/40 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              IMPORTAR .XLSX
              <input
                type="file"
                accept=".xlsx"
                onChange={handleSelecionarArquivoXlsxFrota}
                className="hidden"
              />
            </label>
          </div>
        )}

        {mensagemRelatorio && (
          <div className="w-full text-[11px] font-semibold text-sky-200 bg-slate-900/70 border border-slate-700 rounded-lg px-2.5 py-1.5">
            {mensagemRelatorio}
          </div>
        )}

        {previsaoImportacao && (
          <div className="w-full bg-slate-900/90 border border-slate-600 rounded-xl p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-white uppercase">
                Prévia de Importação (.XLSX): {previsaoImportacao.validas.length} válida(s) •{' '}
                <span className="text-red-400">{previsaoImportacao.erros.length} com erro</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPrevisaoImportacao(null)
                    setItensTriagemFrota([])
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  DESCARTAR
                </button>
                <button
                  type="button"
                  disabled={importandoMassa || previsaoImportacao.validas.length === 0}
                  onClick={handleConfirmarImportacaoMassaFrota}
                  className="px-3 py-1 rounded-lg bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                >
                  {importandoMassa
                    ? 'IMPORTANDO...'
                    : `CONFIRMAR CADASTRO (${previsaoImportacao.validas.length})`}
                </button>
              </div>
            </div>

            {previsaoImportacao.erros.length > 0 && (
              <div className="max-h-28 overflow-y-auto bg-red-950/30 border border-red-500/40 rounded-lg p-2 space-y-1 text-[11px] text-red-200">
                {previsaoImportacao.erros.map((er) => (
                  <div key={er.linha}>
                    <strong>Linha {er.linha}:</strong> {er.motivos.join(' ; ')}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {itensTriagemFrota.length > 0 && (
          <div className="w-full">
            <TriagemImportacaoMassa
              escopo="frota"
              itens={itensTriagemFrota}
              perfil={perfil}
              instituicaoIdContexto={instituicaoContextoFrotaId}
              onAlterarItens={setItensTriagemFrota}
              onItemSalvo={({ item, restantes }) => {
                buscarFrota()
                setMensagemRelatorio(
                  `Linha ${item?.linha} da frota salva no banco (${restantes} pendente(s) na triagem).`
                )
              }}
              onFechar={() => setItensTriagemFrota([])}
            />
          </div>
        )}
      </div>

      {/* Formulário de Cadastro / Edição */}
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
                Vínculo / Instituição <span className="text-qth-orange">*</span>
              </label>
              <select
                required
                disabled={!podeGerirEstruturaFrota}
                value={form.modo_vinculo === 'EXTERNO' ? 'EXTERNO' : form.instituicao_id}
                onChange={(e) => {
                  const val = e.target.value
                  if (val === 'EXTERNO') {
                    setForm((prev) => ({
                      ...prev,
                      modo_vinculo: 'EXTERNO',
                      instituicao_id: '',
                      instituicao_destino_externo_id: isMaster
                        ? prev.instituicao_destino_externo_id
                        : perfil?.instituicao_id || '',
                      compartilhado_pool: false,
                      possui_app: false,
                    }))
                  } else {
                    setForm((prev) => ({
                      ...prev,
                      modo_vinculo: 'PROPRIA',
                      instituicao_id: val,
                      instituicao_destino_externo_id: '',
                    }))
                  }
                }}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
              >
                <option value="">SELECIONE A INSTITUIÇÃO</option>
                {instituicoesOpcoesForm.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                  </option>
                ))}
                <option value="EXTERNO">EXTERNO (RECURSO DE APOIO / AUTOCADASTRADO)</option>
              </select>
            </div>

            {form.modo_vinculo === 'EXTERNO' && isMaster && (
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-amber-300 mb-1 uppercase">
                  Instituição Destino do Recurso Externo <span className="text-qth-orange">*</span>
                </label>
                <select
                  required
                  disabled={!podeGerirEstruturaFrota}
                  value={form.instituicao_destino_externo_id}
                  onChange={(e) =>
                    setForm({ ...form, instituicao_destino_externo_id: e.target.value })
                  }
                  className="w-full bg-qth-bg/80 border border-amber-500/60 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
                >
                  <option value="">SELECIONE PARA QUAL INSTITUIÇÃO VINCULAR ESTE EXTERNO</option>
                  {instituicoes.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}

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

            <div className={form.modo_vinculo === 'EXTERNO' && isMaster ? '' : 'sm:col-span-2 lg:col-span-2'}>
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Base Operacional Cadastrada
              </label>
              <select
                disabled={!podeGerirEstruturaFrota}
                value={form.base_id}
                onChange={(e) => handleBaseChange(e.target.value)}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
              >
                <option value="">SELECIONE A BASE CADASTRADA (OPCIONAL)</option>
                {basesDisponiveisForm.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nome} ({b.cidade} - {b.uf})
                  </option>
                ))}
              </select>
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

            {form.modo_vinculo !== 'EXTERNO' && (
              <div className="sm:col-span-2 lg:col-span-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-qth-bg/60 border border-slate-700/70 rounded-lg px-3 py-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.possui_app)}
                    onChange={(e) => setForm({ ...form, possui_app: e.target.checked })}
                    className="rounded border-slate-500 text-qth-orange focus:ring-qth-orange"
                  />
                  <span>Recurso possui aplicativo QTH Logs</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-bold text-sky-300 uppercase cursor-pointer">
                  <Share2 className="w-3.5 h-3.5 text-sky-400" />
                  <input
                    type="checkbox"
                    checked={Boolean(form.compartilhado_pool)}
                    onChange={(e) => setForm({ ...form, compartilhado_pool: e.target.checked })}
                    className="rounded border-slate-500 text-sky-400 focus:ring-sky-400"
                  />
                  <span>Incluir recurso no sistema de recursos compartilhados? (Mesma UF)</span>
                </label>
              </div>
            )}

            {form.modo_vinculo === 'EXTERNO' && (
              <div className="sm:col-span-2 lg:col-span-4 bg-amber-950/30 border border-amber-500/40 rounded-lg px-3 py-2 text-[11px] text-amber-200">
                Recurso <strong>EXTERNO</strong>: não participa da pool compartilhada e fica visível apenas para a instituição/consórcio vinculado (e gestor master).
              </div>
            )}

            {!editandoId && podeGerirEstruturaFrota && form.modo_vinculo !== 'EXTERNO' && form.possui_app && previaCredencial.emailLogin && (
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

      {/* Pesquisa Global, Proximidade, Datas e Filtros da Aba FROTA */}
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={buscaTexto}
              onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
              placeholder="PESQUISAR POR PREFIXO, PLACA, INSTITUIÇÃO, BASE, REGIONAL, CIDADE, UF OU KM..."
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

        {/* Filtro por Data Única e Intervalo entre Datas */}
        <div className="flex flex-wrap items-center gap-3 bg-qth-bg/65 border border-slate-700/70 rounded-lg px-3 py-2 text-xs">
          <span className="text-[10px] font-extrabold text-sky-300 uppercase flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" />
            Data / Período:
          </span>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
            <span>Data única:</span>
            <input
              type="date"
              value={dataUnica}
              onChange={(e) => setDataUnica(e.target.value)}
              className="bg-qth-card border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
            <span>De:</span>
            <input
              type="date"
              value={dataInicio}
              onChange={(e) => setDataInicio(e.target.value)}
              className="bg-qth-card border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
            <span>Até:</span>
            <input
              type="date"
              value={dataFim}
              onChange={(e) => setDataFim(e.target.value)}
              className="bg-qth-card border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
            />
          </label>
        </div>

        {/* Barra de Ordenação por Proximidade (Lat/Lng das Bases) */}
        <div className="flex flex-wrap items-center gap-2 bg-qth-bg/65 border border-slate-700/70 rounded-lg px-3 py-2">
          <span className="text-[10px] font-extrabold text-emerald-300 uppercase flex items-center gap-1">
            <Navigation className="w-3.5 h-3.5" />
            Proximidade da Base:
          </span>

          <select
            value={modoProximidade}
            onChange={(e) => setModoProximidade(e.target.value)}
            className="bg-qth-card border border-slate-600 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white uppercase focus:outline-none focus:border-qth-orange cursor-pointer"
          >
            <option value="NENHUM">ORDEM PADRÃO (PREFIXO)</option>
            <option value="SEDE">DISTÂNCIA ATÉ BASE DO MUNICÍPIO SEDE</option>
            <option value="ALVO">DISTÂNCIA ATÉ LAT / LNG INFORMADA</option>
          </select>

          {modoProximidade === 'ALVO' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                placeholder="LAT (EX: -23.7663)"
                value={latAlvo}
                onChange={(e) => setLatAlvo(e.target.value)}
                className="w-32 bg-qth-card border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-mono text-sky-300 focus:outline-none focus:border-qth-orange"
              />
              <input
                type="text"
                placeholder="LNG (EX: -53.3250)"
                value={lngAlvo}
                onChange={(e) => setLngAlvo(e.target.value)}
                className="w-32 bg-qth-card border border-slate-600 rounded-lg px-2 py-1 text-[11px] font-mono text-sky-300 focus:outline-none focus:border-qth-orange"
              />
            </div>
          )}

          {pontoReferenciaProximidade && (
            <span className="text-[10px] text-emerald-300 font-semibold">
              Ref: {pontoReferenciaProximidade.label}
            </span>
          )}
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
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors border ${
                  ativo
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
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5">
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
            label="Regional"
            opcoes={opcoesRegionaisFiltro}
            valores={filtroRegionais}
            onChange={setFiltroRegionais}
            placeholderVazio="TODAS"
          />

          <FiltroMultiSelecao
            label="Base"
            opcoes={opcoesBasesFiltro}
            valores={filtroBases}
            onChange={setFiltroBases}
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

      {/* Lista Agrupada de Viaturas */}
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
        <div className="space-y-5">
          {gruposFrotaFiltrados.proprias.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-extrabold text-white uppercase tracking-wide flex items-center gap-2">
                <span>Recursos Próprios ({gruposFrotaFiltrados.proprias.length})</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {gruposFrotaFiltrados.proprias.map((vtr) => renderCardViatura(vtr, 'PROPRIA'))}
              </div>
            </section>
          )}

          {gruposFrotaFiltrados.externas.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-extrabold text-amber-300 uppercase tracking-wide flex items-center gap-2">
                <span>Recursos Externos / Autocadastrados ({gruposFrotaFiltrados.externas.length})</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {gruposFrotaFiltrados.externas.map((vtr) => renderCardViatura(vtr, 'EXTERNO'))}
              </div>
            </section>
          )}

          {(gruposFrotaFiltrados.pool.length > 0 || escopoPool !== 'UF') && (
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-sky-300 uppercase tracking-wide flex items-center gap-2">
                  <span>Pool de Recursos Compartilhados — Mesma UF ({gruposFrotaFiltrados.pool.length})</span>
                </h3>

                <div className="flex items-center gap-1">
                  {[
                    { id: 'UF', label: 'TODA A UF' },
                    { id: 'REGIONAL', label: 'MESMA REGIONAL' },
                    { id: 'SEDE', label: 'MUNICÍPIO SEDE' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEscopoPool(opt.id)}
                      className={`px-2 py-1 rounded text-[10px] font-bold uppercase cursor-pointer border transition-colors ${
                        escopoPool === opt.id
                          ? 'bg-sky-600 text-white border-sky-400'
                          : 'bg-qth-bg/70 text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {gruposFrotaFiltrados.pool.length === 0 ? (
                <p className="text-xs text-slate-400 bg-qth-card/60 border border-slate-800 rounded-xl p-3">
                  Nenhum recurso da POOL encontrado para o escopo selecionado.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {gruposFrotaFiltrados.pool.map((vtr) => renderCardViatura(vtr, 'POOL'))}
                </div>
              )}
            </section>
          )}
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
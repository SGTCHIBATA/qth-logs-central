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
import cidadesData from '../data/cidades.json'
import {
  Building,
  Plus,
  Edit3,
  Save,
  X,
  Search,
  Power,
  MapPin,
  Navigation,
  Crosshair,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Printer,
  Calendar,
} from 'lucide-react'

const OPCOES_SEDE_NUCLEO = [
  'SEDE REGIONAL',
  'POSTO AVANÇADO',
  'BASE OPERACIONAL',
  'QUARTEL / BATALHÃO',
  'UPA MUNICIPAL',
  'UBSF / UNIDADE DE SAÚDE',
  'HOSPITAL / PRONTO SOCORRO',
  'HANGAR / BASE AEROMÉDICA',
]

const FORM_INICIAL = {
  instituicao_id: '',
  regional_saude_id: '',
  nome: '',
  logradouro: '',
  numero: '',
  central_regulacao: '',
  sede: '',
  uf: '',
  cidade: '',
  latitude: '',
  longitude: '',
  ativa: true,
}

function normalizarCoord(val) {
  if (val === null || val === undefined) return null
  const limpa = String(val).trim().replace(',', '.')
  if (!limpa) return null
  const num = Number(limpa)
  return Number.isFinite(num) ? num : null
}

function formatarRegionalBase(reg) {
  if (!reg) return ''
  return `${reg.uf} — ${reg.codigo ? `${reg.codigo} • ` : ''}${String(reg.nome || '').toUpperCase()}`
}

function formatarEnderecoExibicao(logradouro, numero) {
  const rua = String(logradouro || '').trim().toUpperCase()
  const num = String(numero || '').trim().toUpperCase()
  if (!rua && !num) return ''
  if (rua && num) return `${rua}, ${num}`
  return rua || num
}

function extrairChaveDataIsoBase(base) {
  const raw = base?.atualizado_em || base?.criado_em || ''
  if (!raw) return ''
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export default function PainelBases({ perfil }) {
  const [bases, setBases] = useState([])
  const [instituicoes, setInstituicoes] = useState([])
  const [regionais, setRegionais] = useState([])
  const [viaturas, setViaturas] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [form, setForm] = useState(FORM_INICIAL)
  const [editandoId, setEditandoId] = useState(null)
  const [baseOriginal, setBaseOriginal] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [alternandoId, setAlternandoId] = useState(null)
  const [geocodificando, setGeocodificando] = useState(false)
  const [erro, setErro] = useState('')
  const [avisoGeo, setAvisoGeo] = useState('')
  const [buscaTexto, setBuscaTexto] = useState('')
  const [filtroUf, setFiltroUf] = useState('')
  const [filtroRegional, setFiltroRegional] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('TODAS')
  const [dataUnica, setDataUnica] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')

  // Exportação interna, importação em massa .xlsx e fila de triagem
  const [exportandoFormato, setExportandoFormato] = useState('')
  const [mensagemRelatorio, setMensagemRelatorio] = useState('')
  const [previsaoImportacao, setPrevisaoImportacao] = useState(null)
  const [itensTriagemBases, setItensTriagemBases] = useState([])
  const [importandoMassa, setImportandoMassa] = useState(false)

  const isMaster = Boolean(perfil?.is_platform_owner)
  const cargoUpper = String(perfil?.cargo || perfil?.role || '').toUpperCase()
  const podeGerirBases = useMemo(() => {
    if (isMaster) return true
    if (!cargoUpper) return true
    return cargoUpper.includes('COORD') || cargoUpper.includes('GEST') || cargoUpper.includes('ADMIN')
  }, [isMaster, cargoUpper])

  const instituicaoContextoBasesId = useMemo(
    () =>
      isMaster
        ? form.instituicao_id || instituicoes[0]?.id || null
        : perfil?.instituicao_id || null,
    [isMaster, form.instituicao_id, instituicoes, perfil?.instituicao_id]
  )

  const instituicoesDisponiveis = useMemo(() => {
    if (isMaster) return instituicoes
    if (perfil?.instituicao_id) {
      return instituicoes.filter((i) => i.id === perfil.instituicao_id)
    }
    return []
  }, [isMaster, instituicoes, perfil?.instituicao_id])

  const opcoesInstituicoesTriagem = useMemo(
    () =>
      instituicoesDisponiveis.map((inst) => ({
        id: inst.id,
        rotulo: (inst.sigla ? `${inst.sigla} - ` : '') + String(inst.nome || '').toUpperCase(),
      })),
    [instituicoesDisponiveis]
  )

  const opcoesRegionaisTriagem = useMemo(
    () =>
      regionais.map((reg) => ({
        id: reg.id,
        rotulo: formatarRegionalBase(reg),
      })),
    [regionais]
  )

  const regionaisDaUf = useMemo(() => {
    const ufAtual = String(form.uf || '').trim().toUpperCase()
    return regionais.filter((r) => {
      if (r.ativa === false && r.id !== form.regional_saude_id) return false
      if (!ufAtual) return true
      return String(r.uf || '').trim().toUpperCase() === ufAtual
    })
  }, [regionais, form.uf, form.regional_saude_id])

  const opcoesCentraisRegulacao = useMemo(() => {
    const setCentrais = new Set()
    for (const b of bases) {
      const c = String(b?.central_regulacao || '').trim().toUpperCase()
      if (c) setCentrais.add(c)
    }
    const atual = String(form.central_regulacao || '').trim().toUpperCase()
    if (atual) setCentrais.add(atual)
    return Array.from(setCentrais).sort()
  }, [bases, form.central_regulacao])

  const opcoesSedeNucleo = useMemo(() => {
    const lista = [...OPCOES_SEDE_NUCLEO]
    const atual = String(form.sede || '').trim().toUpperCase()
    if (atual && !lista.includes(atual)) lista.push(atual)
    return lista
  }, [form.sede])

  const listaEstados = useMemo(
    () => (cidadesData?.estados || []).map((e) => e.sigla.toUpperCase()).sort(),
    []
  )

  const listaCidades = useMemo(() => {
    const est = (cidadesData?.estados || []).find(
      (e) => e.sigla.toUpperCase() === (form.uf || '').toUpperCase()
    )
    return est ? est.cidades.map((c) => c.toUpperCase()).sort() : []
  }, [form.uf])

  const mapaInstituicoes = useMemo(() => {
    const m = {}
    for (const inst of instituicoes) {
      m[inst.id] = (inst.sigla || inst.nome || '').toUpperCase()
    }
    return m
  }, [instituicoes])

  const mapaRegionais = useMemo(() => {
    const m = {}
    for (const reg of regionais) {
      m[reg.id] = formatarRegionalBase(reg)
    }
    return m
  }, [regionais])

  const opcoesRegionaisFiltro = useMemo(
    () =>
      Array.from(
        new Set(regionais.map((r) => formatarRegionalBase(r)).filter(Boolean))
      ).sort(),
    [regionais]
  )

  const contagemViaturasPorBase = useMemo(() => {
    const m = {}
    for (const vtr of viaturas) {
      if (vtr?.base_id) {
        m[vtr.base_id] = (m[vtr.base_id] || 0) + 1
      }
    }
    return m
  }, [viaturas])

  useEffect(() => {
    carregarDados()

    const channel = supabase
      .channel('bases-operacionais-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bases_operacionais' },
        () => carregarDados()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'regionais_saude' },
        () => carregarDados()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'instituicoes' },
        () => carregarDados()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'viaturas' },
        () => carregarDados()
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  useEffect(() => {
    if (!editandoId && !isMaster && perfil?.instituicao_id && !form.instituicao_id) {
      const instUsr = instituicoes.find((i) => i.id === perfil.instituicao_id)
      setForm((prev) => ({
        ...prev,
        instituicao_id: perfil.instituicao_id,
        uf: prev.uf || (instUsr?.uf || '').toUpperCase(),
        cidade: prev.cidade || (instUsr?.municipio || '').toUpperCase(),
        regional_saude_id: prev.regional_saude_id || instUsr?.regional_saude_id || '',
      }))
    }
  }, [editandoId, isMaster, perfil?.instituicao_id, instituicoes, form.instituicao_id])

  async function carregarDados() {
    const [
      { data: dataBases, error: errBases },
      { data: dataInsts },
      { data: dataRegs },
      { data: dataVtrs },
    ] = await Promise.all([
      supabase.from('bases_operacionais').select('*').order('nome', { ascending: true }),
      supabase.from('instituicoes').select('*').order('nome', { ascending: true }),
      supabase.from('regionais_saude').select('*').order('uf', { ascending: true }).order('nome', { ascending: true }),
      supabase.from('viaturas').select('id, base_id, prefixo'),
    ])

    if (!errBases && dataBases) setBases(dataBases)
    if (dataInsts) setInstituicoes(dataInsts)
    if (dataRegs) setRegionais(dataRegs)
    if (dataVtrs) setViaturas(dataVtrs)
    setCarregando(false)
  }

  async function consultarNominatim(consultaTexto) {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
      consultaTexto
    )}`
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    })
    if (!resp.ok) return null
    const dados = await resp.json()
    if (!Array.isArray(dados) || dados.length === 0) return null
    const latNum = Number(dados[0].lat)
    const lonNum = Number(dados[0].lon)
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return null
    return { latNum, lonNum }
  }

  async function handleBuscarCoordenadasPorEndereco() {
    setErro('')
    setAvisoGeo('')

    const logradouroLimpo = String(form.logradouro || '').trim()
    const numeroLimpo = String(form.numero || '').trim()
    const cidadeLimpa = String(form.cidade || '').trim()
    const ufLimpa = String(form.uf || '').trim().toUpperCase()

    if (!cidadeLimpa && !ufLimpa && !logradouroLimpo) {
      setErro('Informe a Cidade/UF ou o Logradouro e Número antes de buscar latitude e longitude.')
      return
    }

    const logradouroComNumero = [logradouroLimpo, numeroLimpo].filter(Boolean).join(', ')
    const tentativas = [
      [logradouroComNumero, cidadeLimpa, ufLimpa, 'Brasil'].filter(Boolean).join(', '),
      [logradouroLimpo, cidadeLimpa, ufLimpa, 'Brasil'].filter(Boolean).join(', '),
      [cidadeLimpa, ufLimpa, 'Brasil'].filter(Boolean).join(', '),
    ].filter((item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx)

    setGeocodificando(true)
    try {
      let encontrado = null
      let origemUsada = ''

      for (let i = 0; i < tentativas.length; i++) {
        const res = await consultarNominatim(tentativas[i])
        if (res) {
          encontrado = res
          origemUsada = i === 0 ? 'endereço completo' : i === 1 ? 'logradouro' : 'município sede/base'
          break
        }
      }

      if (!encontrado) {
        setErro('Coordenadas não encontradas para o endereço ou município informado. Preencha manualmente se necessário.')
        setGeocodificando(false)
        return
      }

      setForm((prev) => ({
        ...prev,
        latitude: encontrado.latNum.toFixed(6),
        longitude: encontrado.lonNum.toFixed(6),
      }))
      setAvisoGeo(
        `Coordenadas obtidas (${origemUsada}): ${encontrado.latNum.toFixed(6)}, ${encontrado.lonNum.toFixed(6)}`
      )
    } catch {
      setErro('Erro de rede ao consultar latitude e longitude.')
    } finally {
      setGeocodificando(false)
    }
  }

  function iniciarEdicao(base) {
    setEditandoId(base.id)
    setBaseOriginal({ ...base })
    setForm({
      instituicao_id: base.instituicao_id || '',
      regional_saude_id: base.regional_saude_id || '',
      nome: (base.nome || '').toUpperCase(),
      logradouro: (base.logradouro || '').toUpperCase(),
      numero: (base.numero || '').toUpperCase(),
      central_regulacao: (base.central_regulacao || '').toUpperCase(),
      sede: (base.sede || '').toUpperCase(),
      uf: (base.uf || '').toUpperCase(),
      cidade: (base.cidade || '').toUpperCase(),
      latitude:
        base.latitude !== null && base.latitude !== undefined ? String(base.latitude) : '',
      longitude:
        base.longitude !== null && base.longitude !== undefined ? String(base.longitude) : '',
      ativa: base.ativa !== false,
    })
    setErro('')
    setAvisoGeo('')
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setBaseOriginal(null)
    setForm(FORM_INICIAL)
    setErro('')
    setAvisoGeo('')
  }

  async function handleSalvar(e) {
    e.preventDefault()
    if (!podeGerirBases) return
    setErro('')
    setAvisoGeo('')

    const instituicaoEscolhida = isMaster
      ? form.instituicao_id || null
      : perfil?.instituicao_id || null

    if (!instituicaoEscolhida) {
      setErro('Selecione a Instituição responsável pela Base Operacional.')
      return
    }

    const nomeLimpo = form.nome.trim().toUpperCase()
    const ufLimpa = form.uf.trim().toUpperCase()
    const cidadeLimpa = form.cidade.trim().toUpperCase()

    if (!nomeLimpo) {
      setErro('Informe o nome da Base Operacional.')
      return
    }
    if (ufLimpa.length !== 2) {
      setErro('Selecione uma UF válida.')
      return
    }
    if (!cidadeLimpa) {
      setErro('Informe a cidade da Base Operacional.')
      return
    }

    let latFinal = null
    let lngFinal = null
    if (String(form.latitude || '').trim() !== '' || String(form.longitude || '').trim() !== '') {
      latFinal = normalizarCoord(form.latitude)
      lngFinal = normalizarCoord(form.longitude)
      if (latFinal === null || lngFinal === null) {
        setErro('Latitude e Longitude devem ser valores numéricos válidos (ex: -23.7663 e -53.3250).')
        return
      }
      if (latFinal < -90 || latFinal > 90 || lngFinal < -180 || lngFinal > 180) {
        setErro('Latitude deve estar entre -90 e 90 e Longitude entre -180 e 180.')
        return
      }
    }

    setSalvando(true)

    const payload = {
      instituicao_id: instituicaoEscolhida,
      regional_saude_id: form.regional_saude_id || null,
      nome: nomeLimpo,
      logradouro: String(form.logradouro || '').trim().toUpperCase() || null,
      numero: String(form.numero || '').trim().toUpperCase() || null,
      central_regulacao: String(form.central_regulacao || '').trim().toUpperCase() || null,
      sede: String(form.sede || '').trim().toUpperCase() || null,
      uf: ufLimpa,
      cidade: cidadeLimpa,
      latitude: latFinal,
      longitude: lngFinal,
      ativa: Boolean(form.ativa),
      atualizado_em: new Date().toISOString(),
    }

    if (editandoId) {
      const { error } = await supabase
        .from('bases_operacionais')
        .update(payload)
        .eq('id', editandoId)

      if (error) {
        setErro(`Erro ao atualizar Base Operacional: ${error.message}`)
      } else {
        const resAud = await registrarAlteracoesEmLote({
          perfil,
          tabela: 'bases_operacionais',
          registroId: editandoId,
          anterior: baseOriginal,
          novo: payload,
          campos: [
            'instituicao_id',
            'regional_saude_id',
            'nome',
            'logradouro',
            'numero',
            'central_regulacao',
            'sede',
            'uf',
            'cidade',
            'latitude',
            'longitude',
            'ativa',
          ],
        })
        if (!resAud.ok) {
          setErro('Base atualizada, mas houve falha parcial na gravação da auditoria.')
        }
        cancelarEdicao()
        carregarDados()
      }
    } else {
      const { data, error } = await supabase
        .from('bases_operacionais')
        .insert(payload)
        .select()
        .single()

      if (error) {
        setErro(`Erro ao cadastrar Base Operacional: ${error.message}`)
      } else {
        await registrarAuditoria({
          perfil,
          tabela: 'bases_operacionais',
          registroId: data?.id,
          acao: 'CRIACAO',
          campo: 'BASE_OPERACIONAL',
          valorNovo: `${nomeLimpo} (${cidadeLimpa} - ${ufLimpa})`,
        })
        setForm({
          ...FORM_INICIAL,
          instituicao_id: isMaster ? '' : instituicaoEscolhida,
          uf: ufLimpa,
        })
        carregarDados()
      }
    }

    setSalvando(false)
  }

  async function handleAlternarAtiva(base) {
    if (!podeGerirBases || alternandoId === base.id) return
    setAlternandoId(base.id)
    try {
      const novoAtivo = !(base.ativa !== false)
      const { error } = await supabase
        .from('bases_operacionais')
        .update({
          ativa: novoAtivo,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', base.id)

      if (error) {
        alert(`Não foi possível alterar status da Base: ${error.message}`)
        return
      }

      const resAud = await registrarAuditoria({
        perfil,
        tabela: 'bases_operacionais',
        registroId: base.id,
        acao: 'EDICAO',
        campo: 'ativa',
        valorAnterior: String(base.ativa !== false),
        valorNovo: String(novoAtivo),
      })
      if (!resAud.ok) {
        alert('Status da base alterado, mas houve falha na gravação da auditoria.')
      }
      carregarDados()
    } finally {
      setAlternandoId(null)
    }
  }

  const basesFiltradas = useMemo(() => {
    const termo = buscaTexto.trim().toUpperCase()
    return bases.filter((b) => {
      const nome = (b.nome || '').toUpperCase()
      const logradouro = (b.logradouro || '').toUpperCase()
      const numero = (b.numero || '').toUpperCase()
      const enderecoFormatado = formatarEnderecoExibicao(b.logradouro, b.numero)
      const central = (b.central_regulacao || '').toUpperCase()
      const sede = (b.sede || '').toUpperCase()
      const cidade = (b.cidade || '').toUpperCase()
      const uf = (b.uf || '').toUpperCase()
      const instNome = (mapaInstituicoes[b.instituicao_id] || '').toUpperCase()
      const regNome = (mapaRegionais[b.regional_saude_id] || '').toUpperCase()
      const ativa = b.ativa !== false
      const dataBaseIso = extrairChaveDataIsoBase(b)

      if (filtroUf && uf !== filtroUf) return false
      if (filtroRegional && regNome !== filtroRegional) return false
      if (filtroStatus === 'ATIVAS' && !ativa) return false
      if (filtroStatus === 'INATIVAS' && ativa) return false
      if (dataUnica && dataBaseIso !== dataUnica) return false
      if (dataInicio && (!dataBaseIso || dataBaseIso < dataInicio)) return false
      if (dataFim && (!dataBaseIso || dataBaseIso > dataFim)) return false

      if (termo) {
        const bate =
          nome.includes(termo) ||
          logradouro.includes(termo) ||
          numero.includes(termo) ||
          enderecoFormatado.includes(termo) ||
          central.includes(termo) ||
          sede.includes(termo) ||
          cidade.includes(termo) ||
          uf.includes(termo) ||
          instNome.includes(termo) ||
          regNome.includes(termo)
        if (!bate) return false
      }
      return true
    })
  }, [
    bases,
    buscaTexto,
    filtroUf,
    filtroRegional,
    filtroStatus,
    dataUnica,
    dataInicio,
    dataFim,
    mapaInstituicoes,
    mapaRegionais,
  ])

  const filtrosResumoBases = useMemo(() => {
    const partes = []
    if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
    if (filtroUf) partes.push(`UF=${filtroUf}`)
    if (filtroRegional) partes.push(`Regional=${filtroRegional}`)
    if (filtroStatus !== 'TODAS') partes.push(`Status=${filtroStatus}`)
    if (dataUnica) partes.push(`Data=${dataUnica}`)
    if (dataInicio || dataFim) partes.push(`Período=${dataInicio || 'Início'} a ${dataFim || 'Fim'}`)
    return partes.length > 0 ? partes.join(' | ') : 'TODAS AS BASES'
  }, [buscaTexto, filtroUf, filtroRegional, filtroStatus, dataUnica, dataInicio, dataFim])

  const colunasRelatorioBases = useMemo(
    () => [
      { chave: 'nome', rotulo: 'Nome da Base' },
      { chave: 'instituicao', rotulo: 'Instituição' },
      { chave: 'regional', rotulo: 'Regional de Saúde' },
      { chave: 'cidade_uf', rotulo: 'Cidade / UF' },
      { chave: 'endereco', rotulo: 'Endereço' },
      { chave: 'central_regulacao', rotulo: 'Central de Regulação' },
      { chave: 'sede', rotulo: 'Sede / Núcleo' },
      { chave: 'geo', rotulo: 'Latitude / Longitude' },
      { chave: 'viaturas', rotulo: 'Viaturas' },
      { chave: 'ativa', rotulo: 'Ativa' },
    ],
    []
  )

  const linhasRelatorioBases = useMemo(() => {
    return basesFiltradas.map((b) => {
      const temCoords = normalizarCoord(b.latitude) !== null && normalizarCoord(b.longitude) !== null
      return {
        nome: b.nome || '—',
        instituicao: mapaInstituicoes[b.instituicao_id] || '—',
        regional: mapaRegionais[b.regional_saude_id] || '—',
        cidade_uf: [b.cidade, b.uf].filter(Boolean).join(' - ') || '—',
        endereco: formatarEnderecoExibicao(b.logradouro, b.numero) || '—',
        central_regulacao: b.central_regulacao || '—',
        sede: b.sede || '—',
        geo: temCoords ? `${Number(b.latitude).toFixed(6)}, ${Number(b.longitude).toFixed(6)}` : 'NÃO INFORMADA',
        viaturas: String(contagemViaturasPorBase[b.id] || 0),
        ativa: b.ativa !== false ? 'SIM' : 'NÃO',
      }
    })
  }, [basesFiltradas, mapaInstituicoes, mapaRegionais, contagemViaturasPorBase])

  async function handleExportarBases(formato) {
    setMensagemRelatorio('')
    setExportandoFormato(formato)
    try {
      const params = {
        titulo: 'Relatório Interno de Bases Operacionais',
        subtitulo: 'Cadastro geográfico e operacional de bases',
        tabelaAuditoria: 'bases_operacionais',
        nomeArquivoBase: 'relatorio-bases-qth',
        nomeAba: 'Bases',
        colunas: colunasRelatorioBases,
        linhas: linhasRelatorioBases,
        filtrosResumo: filtrosResumoBases,
        perfil,
      }
      if (formato === 'CSV') await exportarRelatorioInternoCsv(params)
      else if (formato === 'EXCEL') await exportarRelatorioInternoExcel(params)
      else if (formato === 'WORD') await exportarRelatorioInternoWord(params)
      else if (formato === 'PDF') await exportarRelatorioInternoPdfImpressao(params)
      setMensagemRelatorio(`Relatório ${formato} exportado com ${linhasRelatorioBases.length} base(s).`)
    } catch (err) {
      setMensagemRelatorio(`Falha ao exportar ${formato}: ${err?.message || 'Erro inesperado'}`)
    } finally {
      setExportandoFormato('')
    }
  }

  async function handleBaixarModeloBases() {
    setMensagemRelatorio('')
    try {
      await baixarModeloXlsxImportacao({ escopo: 'bases', perfil })
      setMensagemRelatorio('Planilha modelo (.xlsx) de Bases Operacionais baixada com restrições.')
    } catch (err) {
      setMensagemRelatorio(`Erro ao gerar modelo .xlsx: ${err?.message || 'Erro inesperado'}`)
    }
  }

  async function handleSelecionarArquivoXlsxBases(e) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setMensagemRelatorio('')
    try {
      const resultado = await lerEValidarArquivoXlsxMassa({ escopo: 'bases', arquivo })
      setPrevisaoImportacao(resultado)
      const itensFila = criarItensTriagemImportacao({
        escopo: 'bases',
        erros: resultado?.erros || [],
        instituicaoIdContexto: instituicaoContextoBasesId,
      })
      setItensTriagemBases(itensFila)
    } catch (err) {
      setPrevisaoImportacao(null)
      setItensTriagemBases([])
      setMensagemRelatorio(`Erro ao ler planilha .xlsx: ${err?.message || 'Arquivo inválido'}`)
    }
  }

  async function handleConfirmarImportacaoMassaBases() {
    if (!previsaoImportacao || previsaoImportacao.validas.length === 0) return
    const instPadraoId = isMaster
      ? form.instituicao_id || instituicoes[0]?.id || null
      : perfil?.instituicao_id || null

    if (!instPadraoId) {
      setMensagemRelatorio('Selecione ou vincule uma instituição antes de confirmar a importação.')
      return
    }

    setImportandoMassa(true)
    setMensagemRelatorio('')
    let inseridas = 0
    let falhas = 0

    for (const item of previsaoImportacao.validas) {
      const d = item.dados
      const { data: baseCriada, error } = await supabase
        .from('bases_operacionais')
        .insert({
          instituicao_id: instPadraoId,
          regional_saude_id: form.regional_saude_id || null,
          nome: d.nome,
          uf: d.uf,
          cidade: d.cidade,
          central_regulacao: d.central_regulacao,
          sede: d.sede,
          cep: d.cep,
          logradouro: d.logradouro,
          numero: d.numero,
          bairro: d.bairro,
          latitude: d.latitude,
          longitude: d.longitude,
          ativa: d.ativa,
          atualizado_em: new Date().toISOString(),
        })
        .select()
        .single()

      if (error) {
        falhas += 1
      } else {
        inseridas += 1
        await registrarAuditoria({
          perfil,
          tabela: 'bases_operacionais',
          registroId: baseCriada?.id,
          acao: 'IMPORTACAO_XLSX',
          campo: 'BASE_OPERACIONAL',
          valorNovo: `${d.nome} (${d.cidade} - ${d.uf})`,
        })
      }
    }

    setImportandoMassa(false)
    setPrevisaoImportacao(null)
    setItensTriagemBases([])
    setMensagemRelatorio(`Importação concluída: ${inseridas} base(s) cadastrada(s)${falhas > 0 ? `, ${falhas} falha(s)` : ''}.`)
    carregarDados()
  }

  return (
    <div className="space-y-4">
      {podeGerirBases && (
        <form
          onSubmit={handleSalvar}
          className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-extrabold text-qth-orange flex items-center gap-2 uppercase">
              <Building className="w-4 h-4" />
              {editandoId
                ? `Editando Base Operacional — ${form.nome}`
                : 'Cadastrar Base Operacional'}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <div className="sm:col-span-1 lg:col-span-3">
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Instituição <span className="text-qth-orange">*</span>
              </label>
              <select
                required
                disabled={!isMaster && Boolean(perfil?.instituicao_id)}
                value={form.instituicao_id}
                onChange={(e) =>
                  setForm({
                    ...form,
                    instituicao_id: e.target.value,
                    regional_saude_id: '',
                  })
                }
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
              >
                <option value="">SELECIONE A INSTITUIÇÃO</option>
                {instituicoesDisponiveis.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-1 lg:col-span-4">
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Nome da Base <span className="text-qth-orange">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="EX: BASE DESCENTRALIZADA UMUARAMA"
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value.toUpperCase() })}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-2">
              <SelectPesquisavel
                label="UF da Base"
                opcoes={listaEstados}
                valor={form.uf}
                onChange={(val) =>
                  setForm({ ...form, uf: val, cidade: '', regional_saude_id: '' })
                }
                required
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-3">
              <SelectPesquisavel
                label="Cidade da Base"
                opcoes={listaCidades}
                valor={form.cidade}
                permiteTextoLivre={true}
                placeholder="EX: UMUARAMA"
                onChange={(val) => setForm({ ...form, cidade: val })}
                required
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-5">
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Logradouro
              </label>
              <input
                type="text"
                placeholder="EX: RUA PADRE JOÃO MARIA DANIEL"
                value={form.logradouro}
                onChange={(e) => setForm({ ...form, logradouro: e.target.value.toUpperCase() })}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-2">
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Número
              </label>
              <input
                type="text"
                placeholder="EX: 1925"
                value={form.numero}
                onChange={(e) => setForm({ ...form, numero: e.target.value.toUpperCase() })}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-3">
              <SelectPesquisavel
                label="Central de Regulação Responsável"
                opcoes={opcoesCentraisRegulacao}
                valor={form.central_regulacao}
                permiteTextoLivre={true}
                placeholder="SELECIONE OU DIGITE UMA CENTRAL"
                onChange={(val) =>
                  setForm({ ...form, central_regulacao: String(val || '').toUpperCase() })
                }
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-2">
              <SelectPesquisavel
                label="Sede / Núcleo Operacional"
                opcoes={opcoesSedeNucleo}
                valor={form.sede}
                permiteTextoLivre={true}
                placeholder="OPCIONAL"
                onChange={(val) =>
                  setForm({ ...form, sede: String(val || '').toUpperCase() })
                }
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-12">
              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                Regional de Saúde (UF)
              </label>
              <select
                value={form.regional_saude_id}
                onChange={(e) => setForm({ ...form, regional_saude_id: e.target.value })}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
              >
                <option value="">SELECIONE A REGIONAL DE SAÚDE (OPCIONAL)</option>
                {regionaisDaUf.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {formatarRegionalBase(reg)}
                  </option>
                ))}
              </select>
            </div>

            {/* Coordenadas Geográficas da Base */}
            <div className="sm:col-span-2 lg:col-span-12 bg-qth-bg/70 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-sky-300 uppercase flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5" />
                  Coordenadas Geográficas da Base (Latitude / Longitude)
                </span>

                <button
                  type="button"
                  disabled={geocodificando}
                  onClick={handleBuscarCoordenadasPorEndereco}
                  className="bg-qth-blue hover:bg-blue-600 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {geocodificando
                    ? 'BUSCANDO LAT/LNG...'
                    : 'OBTER LATITUDE E LONGITUDE PELO ENDEREÇO'}
                </button>
              </div>

              <p className="text-[10px] text-slate-400">
                Usa <strong>Logradouro</strong> + <strong>Número</strong> + <strong>Cidade da Base</strong> + <strong>UF da Base</strong> (com fallback para o município caso o número não conste no mapa).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                    Latitude
                  </label>
                  <input
                    type="text"
                    placeholder="EX: -23.766300"
                    value={form.latitude}
                    onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                    className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-mono text-sky-300 focus:outline-none focus:border-qth-orange"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                    Longitude
                  </label>
                  <input
                    type="text"
                    placeholder="EX: -53.325000"
                    value={form.longitude}
                    onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                    className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-mono text-sky-300 focus:outline-none focus:border-qth-orange"
                  />
                </div>
              </div>

              {avisoGeo && (
                <p className="text-[11px] text-emerald-300 font-semibold">{avisoGeo}</p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.ativa)}
                  onChange={(e) => setForm({ ...form, ativa: e.target.checked })}
                  className="rounded border-slate-500 text-qth-orange focus:ring-qth-orange"
                />
                <span>Base Ativa</span>
              </label>

              <button
                type="submit"
                disabled={salvando}
                className="w-full sm:w-auto bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-bold py-2 px-5 rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                {editandoId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {salvando ? 'SALVANDO...' : editandoId ? 'SALVAR ALTERAÇÕES' : 'CADASTRAR BASE'}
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

      {/* Filtros, Datas, Exportação e Importação .XLSX de Bases */}
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={buscaTexto}
              onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
              placeholder="PESQUISAR BASE, CIDADE, CENTRAL OU REGIONAL..."
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg pl-9 pr-3 py-2 text-xs font-semibold text-white placeholder-slate-500 uppercase focus:outline-none focus:border-qth-orange"
            />
          </div>

          <select
            value={filtroUf}
            onChange={(e) => setFiltroUf(e.target.value)}
            className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
          >
            <option value="">TODAS AS UFS</option>
            {listaEstados.map((uf) => (
              <option key={uf} value={uf}>
                {uf}
              </option>
            ))}
          </select>

          <select
            value={filtroRegional}
            onChange={(e) => setFiltroRegional(e.target.value)}
            className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
          >
            <option value="">TODAS AS REGIONAIS</option>
            {opcoesRegionaisFiltro.map((regLabel) => (
              <option key={regLabel} value={regLabel}>
                {regLabel}
              </option>
            ))}
          </select>

          <select
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
            className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
          >
            <option value="TODAS">TODAS ({bases.length})</option>
            <option value="ATIVAS">SOMENTE ATIVAS</option>
            <option value="INATIVAS">SOMENTE INATIVAS</option>
          </select>
        </div>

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

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-700/60">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-extrabold text-slate-300 uppercase flex items-center gap-1 mr-1">
              <Download className="w-3.5 h-3.5 text-qth-orange" />
              Exportar ({linhasRelatorioBases.length}):
            </span>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarBases('CSV')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-sky-300" />
              CSV
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarBases('EXCEL')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
              EXCEL
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarBases('WORD')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-blue-300" />
              WORD
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarBases('PDF')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 text-amber-300" />
              PDF / IMPRIMIR
            </button>
          </div>

          {podeGerirBases && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleBaixarModeloBases}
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
                  onChange={handleSelecionarArquivoXlsxBases}
                  className="hidden"
                />
              </label>
            </div>
          )}
        </div>

        {mensagemRelatorio && (
          <div className="text-[11px] font-semibold text-sky-200 bg-slate-900/70 border border-slate-700 rounded-lg px-2.5 py-1.5">
            {mensagemRelatorio}
          </div>
        )}

        {previsaoImportacao && (
          <div className="bg-slate-900/90 border border-slate-600 rounded-xl p-3 space-y-2.5 text-xs">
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
                    setItensTriagemBases([])
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  DESCARTAR
                </button>
                <button
                  type="button"
                  disabled={importandoMassa || previsaoImportacao.validas.length === 0}
                  onClick={handleConfirmarImportacaoMassaBases}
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

        {itensTriagemBases.length > 0 && (
          <TriagemImportacaoMassa
            escopo="bases"
            itens={itensTriagemBases}
            perfil={perfil}
            instituicaoIdContexto={instituicaoContextoBasesId}
            opcoesInstituicoes={opcoesInstituicoesTriagem}
            opcoesRegionais={opcoesRegionaisTriagem}
            onAlterarItens={setItensTriagemBases}
            onItemSalvo={({ item, restantes }) => {
              carregarDados()
              setMensagemRelatorio(
                `Linha ${item?.linha} da base salva no banco (${restantes} pendente(s) na triagem).`
              )
            }}
            onFechar={() => setItensTriagemBases([])}
          />
        )}
      </div>

      {carregando ? (
        <p className="text-xs text-slate-400 text-center py-6">CARREGANDO BASES OPERACIONAIS...</p>
      ) : basesFiltradas.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-6">
          NENHUMA BASE OPERACIONAL ENCONTRADA.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {basesFiltradas.map((base) => {
            const ativa = base.ativa !== false
            const instNome = mapaInstituicoes[base.instituicao_id] || ''
            const regNome = mapaRegionais[base.regional_saude_id] || ''
            const qtdVtrs = contagemViaturasPorBase[base.id] || 0
            const enderecoTexto = formatarEnderecoExibicao(base.logradouro, base.numero)
            const temCoords =
              normalizarCoord(base.latitude) !== null &&
              normalizarCoord(base.longitude) !== null

            return (
              <div
                key={base.id}
                className={`bg-qth-card border rounded-xl p-3.5 flex flex-col justify-between gap-3 ${
                  ativa ? 'border-slate-700/70' : 'border-red-900/50 opacity-75'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-extrabold text-white">{base.nome}</span>
                        {instNome && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-sky-900/50 text-sky-300 border border-sky-500/40">
                            {instNome}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {base.cidade} - {base.uf} • {qtdVtrs} recurso(s)
                      </p>
                    </div>

                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border shrink-0 uppercase ${
                        ativa
                          ? 'bg-qth-green/20 text-green-400 border-qth-green/50'
                          : 'bg-qth-red/20 text-red-400 border-qth-red/50'
                      }`}
                    >
                      {ativa ? 'ATIVA' : 'INATIVA'}
                    </span>
                  </div>

                  {regNome && (
                    <p className="text-[11px] text-sky-300 font-semibold">
                      REGIONAL: {regNome}
                    </p>
                  )}

                  {base.central_regulacao && (
                    <p className="text-[11px] text-slate-300">
                      CENTRAL: <strong>{base.central_regulacao}</strong>
                    </p>
                  )}

                  {base.sede && (
                    <p className="text-[11px] text-slate-300">
                      UNIDADE / NÚCLEO: <strong>{base.sede}</strong>
                    </p>
                  )}

                  {enderecoTexto && (
                    <p className="text-[11px] text-slate-400 flex items-start gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-500 mt-0.5" />
                      <span>{enderecoTexto}</span>
                    </p>
                  )}

                  <p className="text-[10px] font-mono text-slate-400">
                    {temCoords
                      ? `GEO: ${Number(base.latitude).toFixed(6)}, ${Number(base.longitude).toFixed(6)}`
                      : 'GEO: NÃO INFORMADA'}
                  </p>
                </div>

                {podeGerirBases && (
                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => iniciarEdicao(base)}
                      className="p-1.5 rounded-lg bg-qth-blue/20 hover:bg-qth-blue text-blue-300 hover:text-white transition-colors cursor-pointer"
                      title="Editar Base Operacional"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={alternandoId === base.id}
                      onClick={() => handleAlternarAtiva(base)}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                        ativa
                          ? 'bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black'
                          : 'bg-qth-green/20 hover:bg-qth-green text-green-300 hover:text-white'
                      }`}
                      title={ativa ? 'Inativar Base' : 'Reativar Base'}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
import { useEffect, useState, useMemo, useRef } from 'react'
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
  UFS_BRASIL,
} from '../utils/importacaoXlsxMassa'
import { criarItensTriagemImportacao } from '../utils/triagemImportacaoMassa'
import TriagemImportacaoMassa from './TriagemImportacaoMassa'
import SelectPesquisavel from './SelectPesquisavel'
import FiltroMultiSelecao from './FiltroMultiSelecao'
import cidadesData from '../data/cidades.json'
import {
  Users,
  ShieldCheck,
  UserPlus,
  Save,
  Trash2,
  ChevronDown,
  ChevronUp,
  X,
  Lock,
  Search,
  RotateCcw,
  KeyRound,
  Eye,
  EyeOff,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Printer,
  Calendar,
} from 'lucide-react'

const TODOS_CARGOS = [
  'GESTOR',
  'COORDENADOR',
  'RADIO OPERADOR',
  'MEDICO REGULADOR',
  'TARM',
  'TRIPULANTE',
]

const FUNCOES_VTR = [
  'MEDICO',
  'ENFERMEIRO',
  'CONDUTOR',
  'TECNICO',
  'ESTAGIO OP.',
  'ALUNO',
  'COORDENACAO',
]

const STATUS_ATIVO = ['ATIVO', 'INATIVO']

const FORM_NOVO_INICIAL = {
  nome_completo: '',
  cpf: '',
  matricula: '',
  email: '',
  cargo: '',
  funcao_vtr: '',
  crm_numero: '',
  crm_uf: '',
  coren_numero: '',
  coren_uf: '',
  base: '',
  municipio_lotacao: '',
  instituicao_id: '',
  viatura_atual_id: '',
  ativo: 'ATIVO',
}

function avaliarRequisitosConselho(cargo, funcaoVtr) {
  const c = String(cargo || '').trim().toUpperCase()
  const f = String(funcaoVtr || '').trim().toUpperCase()

  const exigeCrm = c === 'MEDICO REGULADOR' || f === 'MEDICO'
  const exigeCoren = f === 'ENFERMEIRO' || f === 'TECNICO'
  const pedeCorenOpcional = !exigeCoren && c === 'TARM'

  const mostrarCrm = exigeCrm
  const mostrarCoren = exigeCoren || pedeCorenOpcional

  return {
    exigeCrm,
    exigeCoren,
    pedeCorenOpcional,
    mostrarCrm,
    mostrarCoren,
  }
}

function extrairChaveDataIsoPerfil(usuario) {
  const raw = usuario?.atualizado_em || usuario?.criado_em || ''
  if (!raw) return ''
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function DropdownUfCompacto({
  label,
  valor,
  onChange,
  obrigatorio = false,
  opcionalRotulo = '',
  disabled = false,
}) {
  const [aberto, setAberto] = useState(false)
  const containerRef = useRef(null)

  useEffect(() => {
    if (!aberto) return
    function handleCliqueFora(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setAberto(false)
      }
    }
    document.addEventListener('mousedown', handleCliqueFora)
    return () => document.removeEventListener('mousedown', handleCliqueFora)
  }, [aberto])

  useEffect(() => {
    if (disabled) setAberto(false)
  }, [disabled])

  const ufAtual = String(valor || '').trim().toUpperCase()

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
        {label}{' '}
        {obrigatorio ? (
          <span className="text-qth-orange">*</span>
        ) : opcionalRotulo ? (
          opcionalRotulo
        ) : null}
      </label>

      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setAberto((prev) => !prev)}
        className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase flex items-center justify-between gap-2 disabled:opacity-60 focus:outline-none focus:border-qth-orange cursor-pointer"
      >
        <span className={ufAtual ? 'text-white' : 'text-slate-400'}>
          {ufAtual || 'SELECIONE A UF'}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>

      {aberto && !disabled && (
        <div className="absolute z-30 mt-1 w-full bg-qth-card border border-slate-600 rounded-lg shadow-xl max-h-44 overflow-y-auto py-1">
          {!obrigatorio && (
            <button
              type="button"
              onClick={() => {
                onChange('')
                setAberto(false)
              }}
              className="w-full text-left px-3 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-800 uppercase cursor-pointer"
            >
              — LIMPAR UF —
            </button>
          )}
          {UFS_BRASIL.map((uf) => {
            const selecionada = ufAtual === uf
            return (
              <button
                key={uf}
                type="button"
                onClick={() => {
                  onChange(uf)
                  setAberto(false)
                }}
                className={`w-full text-left px-3 py-1.5 text-xs font-semibold uppercase cursor-pointer ${
                  selecionada
                    ? 'bg-qth-orange text-white font-bold'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {uf}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function PainelGestor({ perfilLogado }) {
  const isMaster = Boolean(perfilLogado?.is_platform_owner)
  const instituicaoLogadaId = perfilLogado?.instituicao_id || ''
  const cargoLogado = (perfilLogado?.cargo || '').toUpperCase()
  const isGestor = cargoLogado === 'GESTOR' || isMaster
  const isCoordenador = cargoLogado === 'COORDENADOR'
  const cargosDisponiveis = isGestor
    ? TODOS_CARGOS
    : TODOS_CARGOS.filter((c) => c !== 'GESTOR')

  const [perfis, setPerfis] = useState([])
  const [viaturas, setViaturas] = useState([])
  const [instituicoes, setInstituicoes] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [mostrarFormNovo, setMostrarFormNovo] = useState(false)
  const [formNovo, setFormNovo] = useState({
    ...FORM_NOVO_INICIAL,
    instituicao_id: instituicaoLogadaId,
  })
  const [criando, setCriando] = useState(false)
  const [erroNovo, setErroNovo] = useState('')
  const [sucessoNovo, setSucessoNovo] = useState('')

  // Pesquisa global, datas e filtros da aba GESTOR
  const [buscaTexto, setBuscaTexto] = useState('')
  const [dataUnica, setDataUnica] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [filtroCargos, setFiltroCargos] = useState([])
  const [filtroBases, setFiltroBases] = useState([])
  const [filtroMunicipios, setFiltroMunicipios] = useState([])
  const [filtroFuncoes, setFiltroFuncoes] = useState([])
  const [filtroViaturas, setFiltroViaturas] = useState([])
  const [filtroStatusContas, setFiltroStatusContas] = useState([])

  // Exportação interna, importação em massa .xlsx e fila de triagem
  const [exportandoFormato, setExportandoFormato] = useState('')
  const [mensagemRelatorio, setMensagemRelatorio] = useState('')
  const [previsaoImportacao, setPrevisaoImportacao] = useState(null)
  const [itensTriagemGestor, setItensTriagemGestor] = useState([])
  const [importandoMassa, setImportandoMassa] = useState(false)

  const [expandidoId, setExpandidoId] = useState(null)
  const [formEdit, setFormEdit] = useState({})
  const [salvandoEdicao, setSalvandoEdicao] = useState(false)

  // Estados para reset de senha
  const [resetSenhaUsuarioId, setResetSenhaUsuarioId] = useState(null)
  const [novaSenhaReset, setNovaSenhaReset] = useState('')
  const [mostrarSenhaReset, setMostrarSenhaReset] = useState(false)
  const [resetandoSenha, setResetandoSenha] = useState(false)
  const [erroResetSenha, setErroResetSenha] = useState('')
  const [sucessoResetSenha, setSucessoResetSenha] = useState('')

  const instituicaoDestinoGestorId = useMemo(
    () =>
      isMaster
        ? formNovo.instituicao_id || instituicaoLogadaId || null
        : instituicaoLogadaId || null,
    [isMaster, formNovo.instituicao_id, instituicaoLogadaId]
  )

  const todasCidades = useMemo(() => {
    const lista = []
    for (const est of cidadesData?.estados || []) {
      for (const cid of est.cidades || []) {
        lista.push(`${cid.toUpperCase()} - ${est.sigla.toUpperCase()}`)
      }
    }
    return lista.sort()
  }, [])

  const viaturasEscopo = useMemo(() => {
    if (isMaster) return viaturas
    if (!instituicaoLogadaId) return viaturas
    return viaturas.filter((v) => v.instituicao_id === instituicaoLogadaId)
  }, [viaturas, isMaster, instituicaoLogadaId])

  const opcoesViaturas = useMemo(
    () => viaturasEscopo.map((v) => v.prefixo.toUpperCase()),
    [viaturasEscopo]
  )

  const mapaPrefixoPorId = useMemo(() => {
    const map = new Map()
    for (const v of viaturasEscopo) {
      map.set(v.id, (v.prefixo || '').toUpperCase())
    }
    return map
  }, [viaturasEscopo])

  const opcoesBases = useMemo(() => {
    const setBases = new Set()
    for (const p of perfis) {
      const b = (p.base || '').trim().toUpperCase()
      if (b) setBases.add(b)
    }
    return Array.from(setBases).sort()
  }, [perfis])

  const opcoesMunicipiosFiltro = useMemo(() => {
    const setMun = new Set()
    for (const p of perfis) {
      const m = (p.municipio_lotacao || '').trim().toUpperCase()
      if (m) setMun.add(m)
    }
    return Array.from(setMun).sort()
  }, [perfis])

  const opcoesFuncoesFiltro = useMemo(
    () => [...FUNCOES_VTR, 'SEM FUNÇÃO'],
    []
  )

  const opcoesViaturasFiltro = useMemo(
    () => [...opcoesViaturas, 'SEM VIATURA'],
    [opcoesViaturas]
  )

  const prefixoVtrNovo = useMemo(() => {
    const v = viaturasEscopo.find((i) => i.id === formNovo.viatura_atual_id)
    return v ? v.prefixo.toUpperCase() : ''
  }, [viaturasEscopo, formNovo.viatura_atual_id])

  const reqNovo = useMemo(
    () => avaliarRequisitosConselho(formNovo.cargo, formNovo.funcao_vtr),
    [formNovo.cargo, formNovo.funcao_vtr]
  )

  const reqEdit = useMemo(
    () => avaliarRequisitosConselho(formEdit.cargo, formEdit.funcao_vtr),
    [formEdit.cargo, formEdit.funcao_vtr]
  )

  useEffect(() => {
    buscarDados()
  }, [isMaster, instituicaoLogadaId])

  async function buscarDados() {
    setCarregando(true)
    let queryPerfis = supabase.from('perfis').select('*')
    let queryViaturas = supabase
      .from('viaturas')
      .select('id, prefixo, instituicao_id')
      .order('prefixo', { ascending: true })

    if (!isMaster && instituicaoLogadaId) {
      queryPerfis = queryPerfis.eq('instituicao_id', instituicaoLogadaId)
      queryViaturas = queryViaturas.eq('instituicao_id', instituicaoLogadaId)
    }

    const [{ data: dataPerfis }, { data: dataVtrs }, { data: dataInsts }] = await Promise.all([
      queryPerfis,
      queryViaturas,
      isMaster
        ? supabase.from('instituicoes').select('*').order('nome', { ascending: true })
        : Promise.resolve({ data: [] }),
    ])

    if (dataPerfis) {
      const ordenados = [...dataPerfis].sort((a, b) =>
        (a.nome_completo || '').localeCompare(b.nome_completo || '')
      )
      setPerfis(ordenados)
    }
    if (dataVtrs) setViaturas(dataVtrs)
    if (dataInsts) setInstituicoes(dataInsts)
    setCarregando(false)
  }

  function podeResetarSenhaAlvo(usuario) {
    if (!isMaster && instituicaoLogadaId && usuario?.instituicao_id && usuario.instituicao_id !== instituicaoLogadaId) {
      return false
    }
    const cargoAlvo = (usuario?.cargo || '').trim().toUpperCase()
    if (isGestor) return true
    if (isCoordenador) {
      return cargoAlvo !== 'GESTOR' && cargoAlvo !== 'COORDENADOR'
    }
    return false
  }

  const temFiltroAtivo =
    buscaTexto.trim() !== '' ||
    dataUnica !== '' ||
    dataInicio !== '' ||
    dataFim !== '' ||
    filtroCargos.length > 0 ||
    filtroBases.length > 0 ||
    filtroMunicipios.length > 0 ||
    filtroFuncoes.length > 0 ||
    filtroViaturas.length > 0 ||
    filtroStatusContas.length > 0

  function limparFiltros() {
    setBuscaTexto('')
    setDataUnica('')
    setDataInicio('')
    setDataFim('')
    setFiltroCargos([])
    setFiltroBases([])
    setFiltroMunicipios([])
    setFiltroFuncoes([])
    setFiltroViaturas([])
    setFiltroStatusContas([])
  }

  const perfisFiltrados = useMemo(() => {
    const termo = buscaTexto.trim().toUpperCase()
    const termoDigitos = termo.replace(/\D/g, '')

    return perfis.filter((u) => {
      if (!isMaster && instituicaoLogadaId && u.instituicao_id !== instituicaoLogadaId && u.id !== perfilLogado?.id) {
        return false
      }

      const nome = (u.nome_completo || '').toUpperCase()
      const matricula = (u.matricula || '').toUpperCase()
      const cpf = (u.cpf || '').replace(/\D/g, '')
      const email = (u.email || '').toUpperCase()
      const base = (u.base || '').toUpperCase()
      const municipio = (u.municipio_lotacao || '').toUpperCase()
      const cargo = (u.cargo || '').toUpperCase()
      const funcao = (u.funcao_vtr || '').toUpperCase()
      const crmNum = (u.crm_numero || '').toUpperCase()
      const crmUf = (u.crm_uf || '').toUpperCase()
      const corenNum = (u.coren_numero || '').toUpperCase()
      const corenUf = (u.coren_uf || '').toUpperCase()
      const prefixoVtr = u.viatura_atual_id
        ? mapaPrefixoPorId.get(u.viatura_atual_id) || ''
        : ''
      const statusConta = u.ativo === false ? 'INATIVO' : 'ATIVO'
      const dataIso = extrairChaveDataIsoPerfil(u)

      if (dataUnica && dataIso !== dataUnica) return false
      if (dataInicio && (!dataIso || dataIso < dataInicio)) return false
      if (dataFim && (!dataIso || dataIso > dataFim)) return false

      if (termo) {
        const matchTexto =
          nome.includes(termo) ||
          matricula.includes(termo) ||
          email.includes(termo) ||
          base.includes(termo) ||
          municipio.includes(termo) ||
          prefixoVtr.includes(termo) ||
          crmNum.includes(termo) ||
          crmUf.includes(termo) ||
          corenNum.includes(termo) ||
          corenUf.includes(termo)
        const matchCpf = termoDigitos.length > 0 && cpf.includes(termoDigitos)
        if (!matchTexto && !matchCpf) return false
      }

      if (filtroCargos.length > 0 && !filtroCargos.includes(cargo)) return false
      if (filtroBases.length > 0 && !filtroBases.includes(base)) return false
      if (filtroMunicipios.length > 0 && !filtroMunicipios.includes(municipio)) return false

      if (filtroFuncoes.length > 0) {
        const valorFuncao = funcao || 'SEM FUNÇÃO'
        if (!filtroFuncoes.includes(valorFuncao)) return false
      }

      if (filtroViaturas.length > 0) {
        const valorViatura = prefixoVtr || 'SEM VIATURA'
        if (!filtroViaturas.includes(valorViatura)) return false
      }

      if (filtroStatusContas.length > 0 && !filtroStatusContas.includes(statusConta)) {
        return false
      }

      return true
    })
  }, [
    perfis,
    isMaster,
    instituicaoLogadaId,
    perfilLogado?.id,
    buscaTexto,
    dataUnica,
    dataInicio,
    dataFim,
    filtroCargos,
    filtroBases,
    filtroMunicipios,
    filtroFuncoes,
    filtroViaturas,
    filtroStatusContas,
    mapaPrefixoPorId,
  ])

  const filtrosResumoGestor = useMemo(() => {
    const partes = []
    if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
    if (dataUnica) partes.push(`Data=${dataUnica}`)
    if (dataInicio || dataFim) partes.push(`Período=${dataInicio || 'Início'} a ${dataFim || 'Fim'}`)
    if (filtroCargos.length > 0) partes.push(`Cargo=${filtroCargos.join(', ')}`)
    if (filtroBases.length > 0) partes.push(`Base=${filtroBases.join(', ')}`)
    if (filtroMunicipios.length > 0) partes.push(`Município=${filtroMunicipios.join(', ')}`)
    if (filtroFuncoes.length > 0) partes.push(`Função=${filtroFuncoes.join(', ')}`)
    if (filtroViaturas.length > 0) partes.push(`Viatura=${filtroViaturas.join(', ')}`)
    if (filtroStatusContas.length > 0) partes.push(`Status=${filtroStatusContas.join(', ')}`)
    return partes.length > 0 ? partes.join(' | ') : 'TODOS OS INTEGRANTES'
  }, [
    buscaTexto,
    dataUnica,
    dataInicio,
    dataFim,
    filtroCargos,
    filtroBases,
    filtroMunicipios,
    filtroFuncoes,
    filtroViaturas,
    filtroStatusContas,
  ])

  const colunasRelatorioGestor = useMemo(
    () => [
      { chave: 'nome_completo', rotulo: 'Nome Completo' },
      { chave: 'matricula', rotulo: 'Matrícula' },
      { chave: 'cargo', rotulo: 'Cargo' },
      { chave: 'funcao_vtr', rotulo: 'Função na VTR' },
      { chave: 'conselho', rotulo: 'CRM / COREN' },
      { chave: 'base', rotulo: 'Base' },
      { chave: 'municipio_lotacao', rotulo: 'Município Lotação' },
      { chave: 'viatura', rotulo: 'Viatura Atual' },
      { chave: 'status', rotulo: 'Status Conta' },
    ],
    []
  )

  const linhasRelatorioGestor = useMemo(() => {
    return perfisFiltrados.map((u) => {
      const partesConselho = []
      if (u.crm_numero || u.crm_uf) {
        partesConselho.push(`CRM ${u.crm_numero || '—'}/${u.crm_uf || '—'}`)
      }
      if (u.coren_numero || u.coren_uf) {
        partesConselho.push(`COREN ${u.coren_numero || '—'}/${u.coren_uf || '—'}`)
      }
      return {
        nome_completo: (u.nome_completo || '—').toUpperCase(),
        matricula: u.matricula || '—',
        cargo: (u.cargo || '—').toUpperCase(),
        funcao_vtr: (u.funcao_vtr || '—').toUpperCase(),
        conselho: partesConselho.length > 0 ? partesConselho.join(' • ') : '—',
        base: (u.base || '—').toUpperCase(),
        municipio_lotacao: (u.municipio_lotacao || '—').toUpperCase(),
        viatura: u.viatura_atual_id ? mapaPrefixoPorId.get(u.viatura_atual_id) || '—' : '—',
        status: u.ativo === false ? 'INATIVO' : 'ATIVO',
      }
    })
  }, [perfisFiltrados, mapaPrefixoPorId])

  async function handleExportarGestor(formato) {
    setMensagemRelatorio('')
    setExportandoFormato(formato)
    try {
      const params = {
        titulo: 'Relatório Interno de Equipes e Permissões',
        subtitulo: 'Gestão operacional e cadastral de integrantes',
        tabelaAuditoria: 'perfis',
        nomeArquivoBase: 'relatorio-equipes-qth',
        nomeAba: 'Equipes',
        colunas: colunasRelatorioGestor,
        linhas: linhasRelatorioGestor,
        filtrosResumo: filtrosResumoGestor,
        perfil: perfilLogado,
      }
      if (formato === 'CSV') await exportarRelatorioInternoCsv(params)
      else if (formato === 'EXCEL') await exportarRelatorioInternoExcel(params)
      else if (formato === 'WORD') await exportarRelatorioInternoWord(params)
      else if (formato === 'PDF') await exportarRelatorioInternoPdfImpressao(params)
      setMensagemRelatorio(`Relatório ${formato} exportado com ${linhasRelatorioGestor.length} integrante(s).`)
    } catch (err) {
      setMensagemRelatorio(`Falha ao exportar ${formato}: ${err?.message || 'Erro inesperado'}`)
    } finally {
      setExportandoFormato('')
    }
  }

  async function handleBaixarModeloGestor() {
    setMensagemRelatorio('')
    try {
      await baixarModeloXlsxImportacao({ escopo: 'gestor', perfil: perfilLogado })
      setMensagemRelatorio('Planilha modelo (.xlsx) de Equipes baixada com validações e regras.')
    } catch (err) {
      setMensagemRelatorio(`Erro ao gerar modelo .xlsx: ${err?.message || 'Erro inesperado'}`)
    }
  }

  async function handleSelecionarArquivoXlsxGestor(e) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setMensagemRelatorio('')
    try {
      const resultado = await lerEValidarArquivoXlsxMassa({ escopo: 'gestor', arquivo })
      setPrevisaoImportacao(resultado)
      const itensFila = criarItensTriagemImportacao({
        escopo: 'gestor',
        erros: resultado?.erros || [],
        instituicaoIdContexto: instituicaoDestinoGestorId,
      })
      setItensTriagemGestor(itensFila)
    } catch (err) {
      setPrevisaoImportacao(null)
      setItensTriagemGestor([])
      setMensagemRelatorio(`Erro ao ler planilha .xlsx: ${err?.message || 'Arquivo inválido'}`)
    }
  }

  async function persistirIntegranteGestorNoBanco(payload) {
    const matBase = payload.matricula || payload.cpf || String(Math.floor(10000 + Math.random() * 90000))
    const { data: novoId, error: rpcError } = await supabase.rpc('criar_usuario_equipe', {
      p_nome_completo: payload.nome_completo,
      p_cargo: payload.cargo,
      p_base: payload.base || '',
      p_municipio_lotacao: payload.municipio_lotacao || '',
      p_matricula: matBase,
      p_cpf: payload.cpf || null,
      p_email: payload.email || null,
      p_funcao_vtr: payload.funcao_vtr || null,
      p_viatura_atual_id: null,
      p_ativo: payload.ativo !== false,
    })

    if (rpcError || !novoId) {
      throw new Error(rpcError?.message || 'Falha ao criar usuário na equipe.')
    }

    const instDestino = payload.instituicao_id || instituicaoDestinoGestorId || null
    const updatePayload = {
      ...(instDestino ? { instituicao_id: instDestino } : {}),
      crm_numero: payload.crm_numero || null,
      crm_uf: payload.crm_uf || null,
      coren_numero: payload.coren_numero || null,
      coren_uf: payload.coren_uf || null,
    }
    await supabase.from('perfis').update(updatePayload).eq('id', novoId)

    return {
      id: novoId,
      ...payload,
      ...updatePayload,
    }
  }

  async function handleConfirmarImportacaoMassaGestor() {
    if (!previsaoImportacao || previsaoImportacao.validas.length === 0) return
    const instDestinoId = instituicaoDestinoGestorId

    if (!isMaster && !instDestinoId) {
      setMensagemRelatorio('Seu usuário não está vinculado a uma instituição para importar equipes.')
      return
    }

    setImportandoMassa(true)
    setMensagemRelatorio('')
    let criados = 0
    let falhas = 0

    for (const item of previsaoImportacao.validas) {
      const d = item.dados
      const matBase = d.matricula || d.cpf || String(Math.floor(10000 + Math.random() * 90000))
      const { data: novoId, error: rpcError } = await supabase.rpc('criar_usuario_equipe', {
        p_nome_completo: d.nome_completo,
        p_cargo: d.cargo,
        p_base: d.base || '',
        p_municipio_lotacao: d.municipio_lotacao || '',
        p_matricula: matBase,
        p_cpf: d.cpf,
        p_email: d.email,
        p_funcao_vtr: d.funcao_vtr,
        p_viatura_atual_id: null,
        p_ativo: d.ativo,
      })

      if (rpcError || !novoId) {
        falhas += 1
      } else {
        criados += 1
        const updatePayload = {
          ...(instDestinoId ? { instituicao_id: instDestinoId } : {}),
          crm_numero: d.crm_numero || null,
          crm_uf: d.crm_uf || null,
          coren_numero: d.coren_numero || null,
          coren_uf: d.coren_uf || null,
        }
        await supabase.from('perfis').update(updatePayload).eq('id', novoId)

        await registrarAuditoria({
          perfil: perfilLogado,
          tabela: 'perfis',
          registroId: novoId,
          acao: 'IMPORTACAO_XLSX',
          campo: 'USUARIO',
          valorNovo: `${d.nome_completo} (${d.cargo}) - MAT: ${matBase}`,
        })
      }
    }

    setImportandoMassa(false)
    setPrevisaoImportacao(null)
    setItensTriagemGestor([])
    setMensagemRelatorio(`Importação concluída: ${criados} integrante(s) criado(s)${falhas > 0 ? `, ${falhas} falha(s)` : ''}.`)
    buscarDados()
  }

  function alternarCard(u) {
    if (expandidoId === u.id) {
      setExpandidoId(null)
      setResetSenhaUsuarioId(null)
      setNovaSenhaReset('')
      setErroResetSenha('')
      setSucessoResetSenha('')
      return
    }
    setExpandidoId(u.id)
    setResetSenhaUsuarioId(null)
    setNovaSenhaReset('')
    setMostrarSenhaReset(false)
    setErroResetSenha('')
    setSucessoResetSenha('')
    setFormEdit({
      nome_completo: (u.nome_completo || '').toUpperCase(),
      cpf: u.cpf || '',
      matricula: (u.matricula || '').toUpperCase(),
      email: u.email || '',
      cargo: (u.cargo || '').toUpperCase(),
      funcao_vtr: (u.funcao_vtr || '').toUpperCase(),
      crm_numero: (u.crm_numero || '').toUpperCase(),
      crm_uf: (u.crm_uf || '').toUpperCase(),
      coren_numero: (u.coren_numero || '').toUpperCase(),
      coren_uf: (u.coren_uf || '').toUpperCase(),
      base: (u.base || '').toUpperCase(),
      municipio_lotacao: (u.municipio_lotacao || '').toUpperCase(),
      instituicao_id: u.instituicao_id || instituicaoLogadaId || '',
      viatura_atual_id: u.viatura_atual_id || '',
      ativo: u.ativo === false ? 'INATIVO' : 'ATIVO',
    })
  }

  function abrirPainelResetSenha(usuario) {
    if (!podeResetarSenhaAlvo(usuario)) return
    if (resetSenhaUsuarioId === usuario.id) {
      setResetSenhaUsuarioId(null)
      setNovaSenhaReset('')
      setErroResetSenha('')
      setSucessoResetSenha('')
      return
    }
    setResetSenhaUsuarioId(usuario.id)
    setNovaSenhaReset('')
    setMostrarSenhaReset(false)
    setErroResetSenha('')
    setSucessoResetSenha('')
  }

  async function handleConfirmarResetSenha(usuario) {
    if (!podeResetarSenhaAlvo(usuario) || resetandoSenha) return
    setErroResetSenha('')
    setSucessoResetSenha('')

    const senhaDigitada = novaSenhaReset
    if (senhaDigitada.length < 6) {
      setErroResetSenha('A nova senha deve ter no mínimo 6 caracteres.')
      return
    }

    setResetandoSenha(true)
    const { error } = await supabase.rpc('resetar_senha_usuario', {
      p_usuario_id: usuario.id,
      p_nova_senha: senhaDigitada,
    })

    if (error) {
      setErroResetSenha(`Erro ao resetar senha: ${error.message}`)
    } else {
      const nomeAlvo = (usuario.nome_completo || 'USUÁRIO').toUpperCase()
      const resAud = await registrarAuditoria({
        perfil: perfilLogado,
        tabela: 'perfis',
        registroId: usuario.id,
        acao: 'EDICAO',
        campo: 'RESET_SENHA_USUARIO',
        valorNovo: `Senha redefinida para ${nomeAlvo} (${(usuario.cargo || '').toUpperCase()})`,
      })
      if (!resAud.ok) {
        setErroResetSenha('Senha redefinida, mas houve falha ao gravar auditoria.')
      }
      setSucessoResetSenha(
        `Senha de ${nomeAlvo} redefinida com sucesso. Nova senha definida: ${senhaDigitada}`
      )
      setNovaSenhaReset('')
    }

    setResetandoSenha(false)
  }

  async function handleCriarUsuario(e) {
    e.preventDefault()
    setErroNovo('')
    setSucessoNovo('')

    const matriculaLimpa = formNovo.matricula.trim().toUpperCase()
    if (!matriculaLimpa) {
      setErroNovo('Informe a matrícula ou registro do integrante.')
      return
    }

    const req = avaliarRequisitosConselho(formNovo.cargo, formNovo.funcao_vtr)
    const crmNumeroLimpo = formNovo.crm_numero.trim().toUpperCase()
    const crmUfLimpo = formNovo.crm_uf.trim().toUpperCase()
    const corenNumeroLimpo = formNovo.coren_numero.trim().toUpperCase()
    const corenUfLimpo = formNovo.coren_uf.trim().toUpperCase()

    if (req.exigeCrm) {
      if (!crmNumeroLimpo || !crmUfLimpo) {
        setErroNovo('Informe o número do CRM e a UF obrigatórios para este perfil/função.')
        return
      }
      if (!UFS_BRASIL.includes(crmUfLimpo)) {
        setErroNovo('Selecione uma UF válida para o CRM.')
        return
      }
    }

    if (req.exigeCoren) {
      if (!corenNumeroLimpo || !corenUfLimpo) {
        setErroNovo('Informe o número do COREN e a UF obrigatórios para este perfil/função.')
        return
      }
      if (!UFS_BRASIL.includes(corenUfLimpo)) {
        setErroNovo('Selecione uma UF válida para o COREN.')
        return
      }
    }

    if (req.pedeCorenOpcional && corenUfLimpo && !UFS_BRASIL.includes(corenUfLimpo)) {
      setErroNovo('Selecione uma UF válida para o COREN.')
      return
    }

    const instituicaoDestinoId = isMaster
      ? formNovo.instituicao_id || instituicaoLogadaId || null
      : instituicaoLogadaId || null

    if (!isMaster && !instituicaoDestinoId) {
      setErroNovo('Seu usuário não está vinculado a uma instituição.')
      return
    }

    const senhaInicial = `@${matriculaLimpa}`

    setCriando(true)
    const nomeUpper = formNovo.nome_completo.trim().toUpperCase()
    const cargoUpper = formNovo.cargo.trim().toUpperCase()
    const baseUpper = formNovo.base.trim().toUpperCase()
    const municipioUpper = formNovo.municipio_lotacao.trim().toUpperCase()
    const cpfLimpo = formNovo.cpf.replace(/\D/g, '') || null
    const emailLimpo = formNovo.email.trim().toLowerCase() || null
    const funcaoUpper = formNovo.funcao_vtr.trim().toUpperCase() || null

    const { data: novoId, error: rpcError } = await supabase.rpc(
      'criar_usuario_equipe',
      {
        p_nome_completo: nomeUpper,
        p_cargo: cargoUpper,
        p_base: baseUpper,
        p_municipio_lotacao: municipioUpper,
        p_matricula: matriculaLimpa,
        p_cpf: cpfLimpo,
        p_email: emailLimpo,
        p_funcao_vtr: funcaoUpper,
        p_viatura_atual_id: formNovo.viatura_atual_id || null,
        p_ativo: formNovo.ativo !== 'INATIVO',
      }
    )

    if (rpcError || !novoId) {
      setErroNovo(`Erro ao criar conta: ${rpcError?.message || 'Verifique os dados.'}`)
    } else {
      const updatePayload = {
        ...(instituicaoDestinoId ? { instituicao_id: instituicaoDestinoId } : {}),
        crm_numero: req.mostrarCrm ? crmNumeroLimpo || null : null,
        crm_uf: req.mostrarCrm ? crmUfLimpo || null : null,
        coren_numero: req.mostrarCoren ? corenNumeroLimpo || null : null,
        coren_uf: req.mostrarCoren ? corenUfLimpo || null : null,
      }
      await supabase.from('perfis').update(updatePayload).eq('id', novoId)

      await registrarAuditoria({
        perfil: perfilLogado,
        tabela: 'perfis',
        registroId: novoId,
        acao: 'CRIACAO',
        campo: 'USUARIO',
        valorNovo: `${nomeUpper} (${cargoUpper}) - MAT: ${matriculaLimpa} - BASE: ${baseUpper}`,
      })
      setSucessoNovo(
        `Usuário ${nomeUpper} criado. 1º login com Nome, CPF ou Matrícula e senha "${senhaInicial}".`
      )
      setFormNovo({
        ...FORM_NOVO_INICIAL,
        instituicao_id: instituicaoLogadaId,
      })
      buscarDados()
    }

    setCriando(false)
  }

  async function handleSalvarEdicao(usuario) {
    if (salvandoEdicao) return

    const req = avaliarRequisitosConselho(formEdit.cargo, formEdit.funcao_vtr)
    const crmNumeroLimpo = (formEdit.crm_numero || '').trim().toUpperCase()
    const crmUfLimpo = (formEdit.crm_uf || '').trim().toUpperCase()
    const corenNumeroLimpo = (formEdit.coren_numero || '').trim().toUpperCase()
    const corenUfLimpo = (formEdit.coren_uf || '').trim().toUpperCase()

    if (req.exigeCrm) {
      if (!crmNumeroLimpo || !crmUfLimpo) {
        alert('Informe o número do CRM e a UF obrigatórios para este perfil/função.')
        return
      }
      if (!UFS_BRASIL.includes(crmUfLimpo)) {
        alert('Selecione uma UF válida para o CRM.')
        return
      }
    }

    if (req.exigeCoren) {
      if (!corenNumeroLimpo || !corenUfLimpo) {
        alert('Informe o número do COREN e a UF obrigatórios para este perfil/função.')
        return
      }
      if (!UFS_BRASIL.includes(corenUfLimpo)) {
        alert('Selecione uma UF válida para o COREN.')
        return
      }
    }

    if (req.pedeCorenOpcional && corenUfLimpo && !UFS_BRASIL.includes(corenUfLimpo)) {
      alert('Selecione uma UF válida para o COREN.')
      return
    }

    setSalvandoEdicao(true)

    try {
      const instituicaoFinalId = isMaster
        ? formEdit.instituicao_id || usuario.instituicao_id || null
        : instituicaoLogadaId || usuario.instituicao_id || null

      const payload = {
        nome_completo: (formEdit.nome_completo || '').trim().toUpperCase(),
        cpf: (formEdit.cpf || '').replace(/\D/g, '') || null,
        matricula: (formEdit.matricula || '').trim().toUpperCase() || null,
        email: (formEdit.email || '').trim().toLowerCase() || null,
        cargo: (formEdit.cargo || '').trim().toUpperCase(),
        funcao_vtr: (formEdit.funcao_vtr || '').trim().toUpperCase() || null,
        crm_numero: req.mostrarCrm ? crmNumeroLimpo || null : null,
        crm_uf: req.mostrarCrm ? crmUfLimpo || null : null,
        coren_numero: req.mostrarCoren ? corenNumeroLimpo || null : null,
        coren_uf: req.mostrarCoren ? corenUfLimpo || null : null,
        base: (formEdit.base || '').trim().toUpperCase(),
        municipio_lotacao: (formEdit.municipio_lotacao || '').trim().toUpperCase(),
        instituicao_id: instituicaoFinalId,
        viatura_atual_id: formEdit.viatura_atual_id || null,
        ativo: formEdit.ativo !== 'INATIVO',
      }

      const { error } = await supabase
        .from('perfis')
        .update(payload)
        .eq('id', usuario.id)

      if (error) {
        alert(`Erro ao atualizar usuário: ${error.message}`)
      } else {
        const resAud = await registrarAlteracoesEmLote({
          perfil: perfilLogado,
          tabela: 'perfis',
          registroId: usuario.id,
          anterior: usuario,
          novo: payload,
          campos: [
            'nome_completo',
            'cpf',
            'matricula',
            'email',
            'cargo',
            'funcao_vtr',
            'crm_numero',
            'crm_uf',
            'coren_numero',
            'coren_uf',
            'base',
            'municipio_lotacao',
            'instituicao_id',
            'viatura_atual_id',
            'ativo',
          ],
        })
        if (!resAud.ok) {
          alert('Alterações salvas, mas houve falha parcial na gravação da auditoria.')
        }
        setExpandidoId(null)
        buscarDados()
      }
    } finally {
      setSalvandoEdicao(false)
    }
  }

  async function handleExcluirUsuario(usuario) {
    if (usuario.id === perfilLogado?.id) {
      alert('Você não pode excluir o seu próprio usuário enquanto está logado.')
      return
    }

    const nomeAtual = (usuario.nome_completo || 'ESTE USUÁRIO').toUpperCase()
    const confirmou = window.confirm(
      `Deseja remover o perfil de ${nomeAtual}? Ele perderá o acesso ao sistema.`
    )
    if (!confirmou) return

    const { error } = await supabase.from('perfis').delete().eq('id', usuario.id)

    if (error) {
      alert(`Erro ao excluir usuário: ${error.message}`)
    } else {
      await registrarAuditoria({
        perfil: perfilLogado,
        tabela: 'perfis',
        registroId: usuario.id,
        acao: 'EXCLUSAO',
        campo: 'USUARIO',
        valorAnterior: `${nomeAtual} (${usuario.cargo || ''})`,
      })
      setExpandidoId(null)
      buscarDados()
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-qth-orange flex items-center gap-2 uppercase">
            <Users className="w-4 h-4" />
            Gestão de Equipes e Permissões
          </h2>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarGestor('CSV')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-sky-300" />
              CSV
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarGestor('EXCEL')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
              EXCEL
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarGestor('WORD')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-blue-300" />
              WORD
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarGestor('PDF')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 text-amber-300" />
              PDF / IMPRIMIR
            </button>

            <button
              type="button"
              onClick={handleBaixarModeloGestor}
              className="bg-sky-950/70 hover:bg-sky-900 text-sky-200 border border-sky-500/40 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              MODELO .XLSX
            </button>
            <label className="bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/40 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              IMPORTAR .XLSX
              <input
                type="file"
                accept=".xlsx"
                onChange={handleSelecionarArquivoXlsxGestor}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setMostrarFormNovo(!mostrarFormNovo)
                setErroNovo('')
                setSucessoNovo('')
              }}
              className="bg-qth-green hover:bg-green-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {mostrarFormNovo ? <X className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
              {mostrarFormNovo ? 'FECHAR' : 'NOVO USUÁRIO'}
            </button>
          </div>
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
                    setItensTriagemGestor([])
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  DESCARTAR
                </button>
                <button
                  type="button"
                  disabled={importandoMassa || previsaoImportacao.validas.length === 0}
                  onClick={handleConfirmarImportacaoMassaGestor}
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

        {itensTriagemGestor.length > 0 && (
          <TriagemImportacaoMassa
            escopo="gestor"
            itens={itensTriagemGestor}
            perfil={perfilLogado}
            instituicaoIdContexto={instituicaoDestinoGestorId}
            onPersistirRegistro={({ payload }) => persistirIntegranteGestorNoBanco(payload)}
            onAlterarItens={setItensTriagemGestor}
            onItemSalvo={({ item, restantes }) => {
              buscarDados()
              setMensagemRelatorio(
                `Linha ${item?.linha} da equipe salva no banco (${restantes} pendente(s) na triagem).`
              )
            }}
            onFechar={() => setItensTriagemGestor([])}
          />
        )}

        {/* Formulário Completo de Criação */}
        {mostrarFormNovo && (
          <form
            onSubmit={handleCriarUsuario}
            className="bg-qth-bg/70 border border-slate-700 rounded-xl p-3.5 space-y-3"
          >
            <p className="text-xs font-bold text-slate-200 uppercase">
              Cadastrar Novo Integrante (Campos com * são obrigatórios • Senha inicial = @ + Matrícula)
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                  Nome Completo <span className="text-qth-orange">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="EX: JOÃO DA SILVA"
                  value={formNovo.nome_completo}
                  onChange={(e) =>
                    setFormNovo({ ...formNovo, nome_completo: e.target.value.toUpperCase() })
                  }
                  className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                  CPF (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="APENAS NÚMEROS"
                  value={formNovo.cpf}
                  onChange={(e) =>
                    setFormNovo({ ...formNovo, cpf: e.target.value.replace(/\D/g, '') })
                  }
                  className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-qth-orange"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                  Matrícula / Registro <span className="text-qth-orange">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="EX: 12345"
                  value={formNovo.matricula}
                  onChange={(e) =>
                    setFormNovo({ ...formNovo, matricula: e.target.value.toUpperCase() })
                  }
                  className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                  E-mail (Opcional)
                </label>
                <input
                  type="email"
                  placeholder="nome@exemplo.com"
                  value={formNovo.email}
                  onChange={(e) =>
                    setFormNovo({ ...formNovo, email: e.target.value })
                  }
                  className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-qth-orange"
                />
              </div>

              <SelectPesquisavel
                label="Cargo"
                opcoes={cargosDisponiveis}
                valor={formNovo.cargo}
                onChange={(val) => setFormNovo({ ...formNovo, cargo: val })}
                required
              />

              <SelectPesquisavel
                label="Função na VTR (Opcional)"
                opcoes={FUNCOES_VTR}
                valor={formNovo.funcao_vtr}
                onChange={(val) => setFormNovo({ ...formNovo, funcao_vtr: val })}
              />

              {reqNovo.mostrarCrm && (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                      CRM <span className="text-qth-orange">*</span>
                    </label>
                    <input
                      type="text"
                      required={reqNovo.exigeCrm}
                      placeholder="EX: 12345"
                      value={formNovo.crm_numero}
                      onChange={(e) =>
                        setFormNovo({ ...formNovo, crm_numero: e.target.value.toUpperCase() })
                      }
                      className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
                    />
                  </div>

                  <DropdownUfCompacto
                    label="UF CRM"
                    obrigatorio={reqNovo.exigeCrm}
                    valor={formNovo.crm_uf}
                    onChange={(val) => setFormNovo({ ...formNovo, crm_uf: val })}
                  />
                </>
              )}

              {reqNovo.mostrarCoren && (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                      COREN {reqNovo.exigeCoren ? <span className="text-qth-orange">*</span> : '(Opcional)'}
                    </label>
                    <input
                      type="text"
                      required={reqNovo.exigeCoren}
                      placeholder="EX: 67890"
                      value={formNovo.coren_numero}
                      onChange={(e) =>
                        setFormNovo({ ...formNovo, coren_numero: e.target.value.toUpperCase() })
                      }
                      className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
                    />
                  </div>

                  <DropdownUfCompacto
                    label="UF COREN"
                    obrigatorio={reqNovo.exigeCoren}
                    opcionalRotulo={reqNovo.exigeCoren ? '' : '(Opcional)'}
                    valor={formNovo.coren_uf}
                    onChange={(val) => setFormNovo({ ...formNovo, coren_uf: val })}
                  />
                </>
              )}

              <SelectPesquisavel
                label="Base"
                opcoes={opcoesBases}
                valor={formNovo.base}
                onChange={(val) => setFormNovo({ ...formNovo, base: val })}
                permiteTextoLivre={true}
                placeholder="EX: BASE UMUARAMA"
                required
              />

              <SelectPesquisavel
                label="Município de Lotação"
                opcoes={todasCidades}
                valor={formNovo.municipio_lotacao}
                onChange={(val) => setFormNovo({ ...formNovo, municipio_lotacao: val })}
                permiteTextoLivre={true}
                placeholder="EX: UMUARAMA - PR"
                required
              />

              {isMaster && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                    Instituição
                  </label>
                  <select
                    value={formNovo.instituicao_id}
                    onChange={(e) =>
                      setFormNovo({ ...formNovo, instituicao_id: e.target.value })
                    }
                    className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
                  >
                    <option value="">SELECIONE A INSTITUIÇÃO</option>
                    {instituicoes.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <SelectPesquisavel
                label="Viatura Atual (Opcional)"
                opcoes={opcoesViaturas}
                valor={prefixoVtrNovo}
                onChange={(prefixo) => {
                  const v = viaturasEscopo.find((i) => i.prefixo.toUpperCase() === prefixo)
                  setFormNovo({ ...formNovo, viatura_atual_id: v ? v.id : '' })
                }}
              />

              <SelectPesquisavel
                label="Status da Conta"
                opcoes={STATUS_ATIVO}
                valor={formNovo.ativo}
                onChange={(val) => setFormNovo({ ...formNovo, ativo: val })}
              />
            </div>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={criando}
                className="bg-qth-orange hover:bg-orange-600 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-lg text-xs cursor-pointer transition-colors"
              >
                {criando ? 'CADASTRANDO...' : 'CRIAR USUÁRIO'}
              </button>
            </div>

            {erroNovo && (
              <p className="text-xs text-red-400 bg-qth-red/15 border border-qth-red/40 p-2 rounded-lg">
                {erroNovo}
              </p>
            )}
            {sucessoNovo && (
              <p className="text-xs text-green-400 bg-qth-green/15 border border-qth-green/40 p-2 rounded-lg">
                {sucessoNovo}
              </p>
            )}
          </form>
        )}

        {/* Pesquisa Global, Datas e Filtros da Aba GESTOR */}
        <div className="bg-qth-bg/70 border border-slate-700/80 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={buscaTexto}
                onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
                placeholder="PESQUISAR POR NOME, MATRÍCULA, CPF, E-MAIL, BASE OU MUNICÍPIO..."
                className="w-full bg-qth-card border border-slate-600 rounded-lg pl-9 pr-8 py-2 text-xs font-semibold text-white placeholder-slate-500 uppercase focus:outline-none focus:border-qth-orange"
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
              <span className="text-[11px] font-bold text-slate-300 bg-qth-card border border-slate-700 px-2.5 py-1.5 rounded-lg">
                {perfisFiltrados.length} DE {perfis.length}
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

          <div className="flex flex-wrap items-center gap-3 bg-qth-card/70 border border-slate-700/70 rounded-lg px-3 py-2 text-xs">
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
                className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
              <span>De:</span>
              <input
                type="date"
                value={dataInicio}
                onChange={(e) => setDataInicio(e.target.value)}
                className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 font-semibold">
              <span>Até:</span>
              <input
                type="date"
                value={dataFim}
                onChange={(e) => setDataFim(e.target.value)}
                className="bg-qth-bg border border-slate-600 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-qth-orange"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <FiltroMultiSelecao
              label="Cargo"
              opcoes={TODOS_CARGOS}
              valores={filtroCargos}
              onChange={setFiltroCargos}
              placeholderVazio="TODOS"
            />

            <FiltroMultiSelecao
              label="Base"
              opcoes={opcoesBases}
              valores={filtroBases}
              onChange={setFiltroBases}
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
              label="Função na VTR"
              opcoes={opcoesFuncoesFiltro}
              valores={filtroFuncoes}
              onChange={setFiltroFuncoes}
              placeholderVazio="TODAS"
            />

            <FiltroMultiSelecao
              label="Viatura Atual"
              opcoes={opcoesViaturasFiltro}
              valores={filtroViaturas}
              onChange={setFiltroViaturas}
              placeholderVazio="TODAS"
            />

            <FiltroMultiSelecao
              label="Status da Conta"
              opcoes={STATUS_ATIVO}
              valores={filtroStatusContas}
              onChange={setFiltroStatusContas}
              placeholderVazio="TODOS"
            />
          </div>
        </div>

        {/* Lista de Usuários */}
        {carregando ? (
          <p className="text-xs text-slate-400 py-4 text-center">CARREGANDO EQUIPES...</p>
        ) : perfisFiltrados.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs text-slate-400">
              NENHUM USUÁRIO ENCONTRADO COM OS FILTROS ATUAIS.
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
          <div className="space-y-2.5">
            {perfisFiltrados.map((u) => {
              const aberto = expandidoId === u.id
              const cargoAlvo = (u.cargo || 'SEM CARGO').toUpperCase()
              const bloqueadoPorHierarquia = !isGestor && cargoAlvo === 'GESTOR'
              const permiteResetarSenha = podeResetarSenhaAlvo(u)
              const painelResetAberto = resetSenhaUsuarioId === u.id
              const prefixoVtrEdit =
                viaturasEscopo.find((v) => v.id === formEdit.viatura_atual_id)?.prefixo?.toUpperCase() || ''
              const prefixoVtrCard = u.viatura_atual_id
                ? mapaPrefixoPorId.get(u.viatura_atual_id) || ''
                : ''

              return (
                <div
                  key={u.id}
                  className="bg-qth-bg/60 border border-slate-700/60 rounded-lg transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => alternarCard(u)}
                    className="w-full p-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 rounded-lg cursor-pointer transition-colors"
                  >
                    <div>
                      <p className="text-xs font-extrabold text-white uppercase flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-qth-orange" />
                        {(u.nome_completo || 'SEM NOME').toUpperCase()}
                        {u.ativo === false && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-qth-red/20 text-red-400">
                            INATIVO
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        MAT: {u.matricula || '—'} • BASE: {u.base || '—'} • {u.municipio_lotacao || '—'}
                        {u.funcao_vtr ? ` • ${u.funcao_vtr.toUpperCase()}` : ''}
                        {prefixoVtrCard ? ` • VTR: ${prefixoVtrCard}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-slate-800 border border-slate-600 text-qth-orange">
                        {cargoAlvo}
                      </span>
                      {aberto ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {aberto && (
                    <div className="p-3 pt-2 border-t border-slate-700/60 space-y-3">
                      {bloqueadoPorHierarquia && (
                        <p className="text-[11px] text-yellow-300 bg-qth-yellow/10 border border-qth-yellow/30 p-2 rounded-lg flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" />
                          PERFIL DE GESTOR — SOMENTE LEITURA PARA COORDENADORES.
                        </p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                            Nome Completo
                          </label>
                          <input
                            type="text"
                            disabled={bloqueadoPorHierarquia}
                            value={formEdit.nome_completo || ''}
                            onChange={(e) =>
                              setFormEdit({ ...formEdit, nome_completo: e.target.value.toUpperCase() })
                            }
                            className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                            CPF
                          </label>
                          <input
                            type="text"
                            disabled={bloqueadoPorHierarquia}
                            value={formEdit.cpf || ''}
                            onChange={(e) =>
                              setFormEdit({ ...formEdit, cpf: e.target.value.replace(/\D/g, '') })
                            }
                            className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                            Matrícula / Registro
                          </label>
                          <input
                            type="text"
                            disabled={bloqueadoPorHierarquia}
                            value={formEdit.matricula || ''}
                            onChange={(e) =>
                              setFormEdit({ ...formEdit, matricula: e.target.value.toUpperCase() })
                            }
                            className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                            E-mail
                          </label>
                          <input
                            type="email"
                            disabled={bloqueadoPorHierarquia}
                            value={formEdit.email || ''}
                            onChange={(e) =>
                              setFormEdit({ ...formEdit, email: e.target.value })
                            }
                            className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                          />
                        </div>

                        <SelectPesquisavel
                          label="Cargo"
                          opcoes={bloqueadoPorHierarquia ? TODOS_CARGOS : cargosDisponiveis}
                          valor={formEdit.cargo || ''}
                          disabled={bloqueadoPorHierarquia}
                          onChange={(val) => setFormEdit({ ...formEdit, cargo: val })}
                        />

                        <SelectPesquisavel
                          label="Função na VTR"
                          opcoes={FUNCOES_VTR}
                          valor={formEdit.funcao_vtr || ''}
                          disabled={bloqueadoPorHierarquia}
                          onChange={(val) => setFormEdit({ ...formEdit, funcao_vtr: val })}
                        />

                        {reqEdit.mostrarCrm && (
                          <>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                                CRM <span className="text-qth-orange">*</span>
                              </label>
                              <input
                                type="text"
                                disabled={bloqueadoPorHierarquia}
                                value={formEdit.crm_numero || ''}
                                onChange={(e) =>
                                  setFormEdit({ ...formEdit, crm_numero: e.target.value.toUpperCase() })
                                }
                                className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                              />
                            </div>

                            <DropdownUfCompacto
                              label="UF CRM"
                              obrigatorio={reqEdit.exigeCrm}
                              disabled={bloqueadoPorHierarquia}
                              valor={formEdit.crm_uf || ''}
                              onChange={(val) => setFormEdit({ ...formEdit, crm_uf: val })}
                            />
                          </>
                        )}

                        {reqEdit.mostrarCoren && (
                          <>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                                COREN {reqEdit.exigeCoren ? <span className="text-qth-orange">*</span> : '(Opcional)'}
                              </label>
                              <input
                                type="text"
                                disabled={bloqueadoPorHierarquia}
                                value={formEdit.coren_numero || ''}
                                onChange={(e) =>
                                  setFormEdit({ ...formEdit, coren_numero: e.target.value.toUpperCase() })
                                }
                                className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                              />
                            </div>

                            <DropdownUfCompacto
                              label="UF COREN"
                              obrigatorio={reqEdit.exigeCoren}
                              opcionalRotulo={reqEdit.exigeCoren ? '' : '(Opcional)'}
                              disabled={bloqueadoPorHierarquia}
                              valor={formEdit.coren_uf || ''}
                              onChange={(val) => setFormEdit({ ...formEdit, coren_uf: val })}
                            />
                          </>
                        )}

                        <SelectPesquisavel
                          label="Base"
                          opcoes={opcoesBases}
                          valor={formEdit.base || ''}
                          disabled={bloqueadoPorHierarquia}
                          permiteTextoLivre={true}
                          placeholder="EX: BASE UMUARAMA"
                          onChange={(val) => setFormEdit({ ...formEdit, base: val })}
                        />

                        <SelectPesquisavel
                          label="Município de Lotação"
                          opcoes={todasCidades}
                          valor={formEdit.municipio_lotacao || ''}
                          disabled={bloqueadoPorHierarquia}
                          permiteTextoLivre={true}
                          onChange={(val) => setFormEdit({ ...formEdit, municipio_lotacao: val })}
                        />

                        {isMaster && (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
                              Instituição
                            </label>
                            <select
                              disabled={bloqueadoPorHierarquia}
                              value={formEdit.instituicao_id || ''}
                              onChange={(e) =>
                                setFormEdit({ ...formEdit, instituicao_id: e.target.value })
                              }
                              className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-60 focus:outline-none focus:border-qth-orange"
                            >
                              <option value="">SEM INSTITUIÇÃO</option>
                              {instituicoes.map((inst) => (
                                <option key={inst.id} value={inst.id}>
                                  {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <SelectPesquisavel
                          label="Viatura Atual"
                          opcoes={opcoesViaturas}
                          valor={prefixoVtrEdit}
                          disabled={bloqueadoPorHierarquia}
                          onChange={(prefixo) => {
                            const v = viaturasEscopo.find((i) => i.prefixo.toUpperCase() === prefixo)
                            setFormEdit({ ...formEdit, viatura_atual_id: v ? v.id : '' })
                          }}
                        />

                        <SelectPesquisavel
                          label="Status da Conta"
                          opcoes={STATUS_ATIVO}
                          valor={formEdit.ativo || 'ATIVO'}
                          disabled={bloqueadoPorHierarquia}
                          onChange={(val) => setFormEdit({ ...formEdit, ativo: val })}
                        />
                      </div>

                      {painelResetAberto && permiteResetarSenha && (
                        <div className="bg-qth-card border border-qth-orange/60 rounded-xl p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
                              <KeyRound className="w-3.5 h-3.5" />
                              Redefinir Senha de {(u.nome_completo || 'USUÁRIO').toUpperCase()}
                            </span>
                            <button
                              type="button"
                              onClick={() => abrirPainelResetSenha(u)}
                              className="text-slate-400 hover:text-white cursor-pointer"
                              title="Fechar redefinição de senha"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1 min-w-[220px]">
                              <input
                                type={mostrarSenhaReset ? 'text' : 'password'}
                                value={novaSenhaReset}
                                onChange={(e) => setNovaSenhaReset(e.target.value)}
                                placeholder="DIGITE A NOVA SENHA (MÍN. 6 CARACTERES)"
                                className="w-full bg-qth-bg border border-slate-600 rounded-lg pl-3 pr-9 py-2 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-qth-orange"
                              />
                              <button
                                type="button"
                                onClick={() => setMostrarSenhaReset((prev) => !prev)}
                                className="text-slate-400 hover:text-white absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                                title={mostrarSenhaReset ? 'Ocultar senha' : 'Mostrar senha'}
                              >
                                {mostrarSenhaReset ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            <button
                              type="button"
                              disabled={resetandoSenha || novaSenhaReset.length < 6}
                              onClick={() => handleConfirmarResetSenha(u)}
                              className="bg-qth-orange hover:bg-orange-600 disabled:opacity-50 text-white font-bold px-3.5 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              {resetandoSenha ? 'REDEFININDO...' : 'CONFIRMAR NOVA SENHA'}
                            </button>
                          </div>

                          {erroResetSenha && (
                            <p className="text-xs text-red-400 bg-qth-red/15 border border-qth-red/40 p-2 rounded-lg">
                              {erroResetSenha}
                            </p>
                          )}

                          {sucessoResetSenha && (
                            <p className="text-xs text-green-400 bg-qth-green/15 border border-qth-green/40 p-2 rounded-lg font-semibold">
                              {sucessoResetSenha}
                            </p>
                          )}
                        </div>
                      )}

                      {(!bloqueadoPorHierarquia || permiteResetarSenha) && (
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          {permiteResetarSenha && (
                            <button
                              type="button"
                              onClick={() => abrirPainelResetSenha(u)}
                              className="bg-qth-orange/20 hover:bg-qth-orange text-orange-300 hover:text-white border border-qth-orange/40 font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              RESETAR SENHA
                            </button>
                          )}

                          {!bloqueadoPorHierarquia && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleExcluirUsuario(u)}
                                className="bg-qth-red/20 hover:bg-qth-red text-red-300 hover:text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                EXCLUIR
                              </button>

                              <button
                                type="button"
                                disabled={salvandoEdicao}
                                onClick={() => handleSalvarEdicao(u)}
                                className="bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <Save className="w-3.5 h-3.5" />
                                {salvandoEdicao ? 'SALVANDO...' : 'SALVAR ALTERAÇÕES'}
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
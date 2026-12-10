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
  Building2,
  Plus,
  Edit3,
  Save,
  X,
  Server,
  Truck,
  ShieldCheck,
  ShieldAlert,
  Search,
  RotateCcw,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Printer,
  Calendar,
} from 'lucide-react'

const FORM_INSTITUICAO_INICIAL = {
  nome: '',
  sigla: '',
  uf: '',
  municipio: '',
  regional_saude_id: '',
  ativa: true,
  limite_viaturas: '50',
  limite_usuarios: '300',
  routing_enabled: false,
  routing_mode: 'OSRM_DEFAULT',
  routing_url: '',
  routing_timeout_ms: '3000',
  observacoes_plataforma: '',
}

function extrairChaveDataIsoInst(inst) {
  const raw = inst?.atualizado_em || inst?.criado_em || ''
  if (!raw) return ''
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export default function PainelInstituicoes({ perfilLogado }) {
  const isMaster = Boolean(perfilLogado?.is_platform_owner)

  const [instituicoes, setInstituicoes] = useState([])
  const [regionais, setRegionais] = useState([])
  const [viaturas, setViaturas] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [operacaoVinculoEmAndamento, setOperacaoVinculoEmAndamento] = useState(false)
  const [confirmacaoDesvinculo, setConfirmacaoDesvinculo] = useState(null)
  const [erro, setErro] = useState('')
  const [mensagem, setMensagem] = useState('')

  const [form, setForm] = useState(FORM_INSTITUICAO_INICIAL)
  const [editandoId, setEditandoId] = useState(null)
  const [instOriginal, setInstOriginal] = useState(null)

  const [instituicaoGestaoVtrsId, setInstituicaoGestaoVtrsId] = useState('')
  const [viaturaSelecionadaParaVincular, setViaturaSelecionadaParaVincular] = useState('')

  // Filtros, datas, exportação e importação em massa .xlsx
  const [buscaTexto, setBuscaTexto] = useState('')
  const [filtroUf, setFiltroUf] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('TODAS')
  const [dataUnica, setDataUnica] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [exportandoFormato, setExportandoFormato] = useState('')
  const [previsaoImportacao, setPrevisaoImportacao] = useState(null)
  const [itensTriagemInstituicoes, setItensTriagemInstituicoes] = useState([])
  const [importandoMassa, setImportandoMassa] = useState(false)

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

  const regionaisDaUf = useMemo(() => {
    const ufLimpa = (form.uf || '').trim().toUpperCase()
    return regionais.filter((r) => {
      if (r.ativa === false && r.id !== form.regional_saude_id) return false
      if (!ufLimpa) return true
      return (r.uf || '').trim().toUpperCase() === ufLimpa
    })
  }, [regionais, form.uf, form.regional_saude_id])

  const mapaRegionais = useMemo(() => {
    const map = {}
    for (const r of regionais) {
      map[r.id] = `${r.uf} — ${r.codigo ? `${r.codigo} • ` : ''}${(r.nome || '').toUpperCase()}`
    }
    return map
  }, [regionais])

  useEffect(() => {
    if (!isMaster) {
      setCarregando(false)
      return
    }
    carregarDados()
  }, [isMaster])

  async function carregarDados() {
    setCarregando(true)
    const [{ data: dataInsts, error: errInsts }, { data: dataVtrs }, { data: dataRegs }] = await Promise.all([
      supabase.from('instituicoes').select('*').order('nome', { ascending: true }),
      supabase.from('viaturas').select('*').order('prefixo', { ascending: true }),
      supabase.from('regionais_saude').select('*').order('uf', { ascending: true }).order('nome', { ascending: true }),
    ])

    if (!errInsts && dataInsts) {
      setInstituicoes(dataInsts)
      if (!instituicaoGestaoVtrsId && dataInsts.length > 0) {
        setInstituicaoGestaoVtrsId(dataInsts[0].id)
      }
    }
    if (dataVtrs) {
      setViaturas(dataVtrs)
    }
    if (dataRegs) {
      setRegionais(dataRegs)
    }
    setCarregando(false)
  }

  const temFiltroAtivo =
    buscaTexto.trim() !== '' ||
    filtroUf !== '' ||
    filtroStatus !== 'TODAS' ||
    dataUnica !== '' ||
    dataInicio !== '' ||
    dataFim !== ''

  function limparFiltrosInstituicoes() {
    setBuscaTexto('')
    setFiltroUf('')
    setFiltroStatus('TODAS')
    setDataUnica('')
    setDataInicio('')
    setDataFim('')
  }

  const instituicoesFiltradas = useMemo(() => {
    const termo = buscaTexto.trim().toUpperCase()
    return instituicoes.filter((inst) => {
      const nome = (inst.nome || '').toUpperCase()
      const sigla = (inst.sigla || '').toUpperCase()
      const uf = (inst.uf || '').toUpperCase()
      const municipio = (inst.municipio || '').toUpperCase()
      const regLabel = (inst.regional_saude_id ? mapaRegionais[inst.regional_saude_id] || '' : '').toUpperCase()
      const urlRota = (inst.routing_url || inst.routing_endpoint_url || '').toUpperCase()
      const ativa = inst.ativa !== false
      const dataIso = extrairChaveDataIsoInst(inst)

      if (filtroUf && uf !== filtroUf) return false
      if (filtroStatus === 'ATIVAS' && !ativa) return false
      if (filtroStatus === 'INATIVAS' && ativa) return false
      if (dataUnica && dataIso !== dataUnica) return false
      if (dataInicio && (!dataIso || dataIso < dataInicio)) return false
      if (dataFim && (!dataIso || dataIso > dataFim)) return false

      if (termo) {
        const bate =
          nome.includes(termo) ||
          sigla.includes(termo) ||
          uf.includes(termo) ||
          municipio.includes(termo) ||
          regLabel.includes(termo) ||
          urlRota.includes(termo)
        if (!bate) return false
      }
      return true
    })
  }, [instituicoes, buscaTexto, filtroUf, filtroStatus, dataUnica, dataInicio, dataFim, mapaRegionais])

  const filtrosResumoInstituicoes = useMemo(() => {
    const partes = []
    if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
    if (filtroUf) partes.push(`UF=${filtroUf}`)
    if (filtroStatus !== 'TODAS') partes.push(`Status=${filtroStatus}`)
    if (dataUnica) partes.push(`Data=${dataUnica}`)
    if (dataInicio || dataFim) partes.push(`Período=${dataInicio || 'Início'} a ${dataFim || 'Fim'}`)
    return partes.length > 0 ? partes.join(' | ') : 'TODAS AS INSTITUIÇÕES'
  }, [buscaTexto, filtroUf, filtroStatus, dataUnica, dataInicio, dataFim])

  const colunasRelatorioInstituicoes = useMemo(
    () => [
      { chave: 'nome', rotulo: 'Nome da Instituição' },
      { chave: 'sigla', rotulo: 'Sigla' },
      { chave: 'municipio_uf', rotulo: 'Município / UF' },
      { chave: 'regional', rotulo: 'Regional de Saúde' },
      { chave: 'viaturas', rotulo: 'Viaturas' },
      { chave: 'limites', rotulo: 'Limites (VTR/USR)' },
      { chave: 'roteamento', rotulo: 'Servidor de Rotas' },
      { chave: 'ativa', rotulo: 'Ativa' },
    ],
    []
  )

  const linhasRelatorioInstituicoes = useMemo(() => {
    return instituicoesFiltradas.map((inst) => {
      const qtdVtrs = viaturas.filter((v) => v.instituicao_id === inst.id).length
      const urlExibida = inst.routing_url || inst.routing_endpoint_url
      return {
        nome: (inst.nome || '—').toUpperCase(),
        sigla: (inst.sigla || '—').toUpperCase(),
        municipio_uf: [inst.municipio, inst.uf].filter(Boolean).join(' - ') || '—',
        regional: inst.regional_saude_id ? mapaRegionais[inst.regional_saude_id] || '—' : '—',
        viaturas: String(qtdVtrs),
        limites: `${inst.limite_viaturas ?? '—'} / ${inst.limite_usuarios ?? '—'}`,
        roteamento:
          inst.routing_enabled && urlExibida
            ? `${inst.routing_mode} (${urlExibida})`
            : 'PADRÃO (OSRM_DEFAULT)',
        ativa: inst.ativa !== false ? 'SIM' : 'NÃO',
      }
    })
  }, [instituicoesFiltradas, viaturas, mapaRegionais])

  async function handleExportarInstituicoes(formato) {
    setMensagem('')
    setErro('')
    setExportandoFormato(formato)
    try {
      const params = {
        titulo: 'Relatório Interno de Instituições e Roteamento',
        subtitulo: 'Gestão institucional, cotas e servidores de rota',
        tabelaAuditoria: 'instituicoes',
        nomeArquivoBase: 'relatorio-instituicoes-qth',
        nomeAba: 'Instituições',
        colunas: colunasRelatorioInstituicoes,
        linhas: linhasRelatorioInstituicoes,
        filtrosResumo: filtrosResumoInstituicoes,
        perfil: perfilLogado,
      }
      if (formato === 'CSV') await exportarRelatorioInternoCsv(params)
      else if (formato === 'EXCEL') await exportarRelatorioInternoExcel(params)
      else if (formato === 'WORD') await exportarRelatorioInternoWord(params)
      else if (formato === 'PDF') await exportarRelatorioInternoPdfImpressao(params)
      setMensagem(`Relatório ${formato} exportado com ${linhasRelatorioInstituicoes.length} instituição(ões).`)
    } catch (err) {
      setErro(`Falha ao exportar ${formato}: ${err?.message || 'Erro inesperado'}`)
    } finally {
      setExportandoFormato('')
    }
  }

  async function handleBaixarModeloInstituicoes() {
    setMensagem('')
    setErro('')
    try {
      await baixarModeloXlsxImportacao({ escopo: 'instituicoes', perfil: perfilLogado })
      setMensagem('Planilha modelo (.xlsx) de Instituições baixada com validações e regras.')
    } catch (err) {
      setErro(`Erro ao gerar modelo .xlsx: ${err?.message || 'Erro inesperado'}`)
    }
  }

  async function handleSelecionarArquivoXlsxInstituicoes(e) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setMensagem('')
    setErro('')
    try {
      const resultado = await lerEValidarArquivoXlsxMassa({ escopo: 'instituicoes', arquivo })
      setPrevisaoImportacao(resultado)
      const itensFila = criarItensTriagemImportacao({
        escopo: 'instituicoes',
        erros: resultado?.erros || [],
      })
      setItensTriagemInstituicoes(itensFila)
    } catch (err) {
      setPrevisaoImportacao(null)
      setItensTriagemInstituicoes([])
      setErro(`Erro ao ler planilha .xlsx: ${err?.message || 'Arquivo inválido'}`)
    }
  }

  async function handleConfirmarImportacaoMassaInstituicoes() {
    if (!previsaoImportacao || previsaoImportacao.validas.length === 0) return
    setImportandoMassa(true)
    setErro('')
    setMensagem('')
    let criadas = 0
    let falhas = 0

    for (const item of previsaoImportacao.validas) {
      const d = item.dados
      const { data: instCriada, error } = await supabase
        .from('instituicoes')
        .insert({
          nome: d.nome,
          sigla: d.sigla,
          uf: d.uf,
          municipio: d.municipio,
          regional_saude_id: form.regional_saude_id || null,
          ativa: d.ativa,
          limite_viaturas: d.limite_viaturas ?? 50,
          limite_usuarios: d.limite_usuarios ?? 300,
          routing_enabled: d.routing_enabled,
          routing_mode: d.routing_mode,
          routing_url: d.routing_url,
          routing_endpoint_url: d.routing_url,
          routing_timeout_ms: d.routing_timeout_ms ?? 3000,
          observacoes_plataforma: d.observacoes_plataforma,
          atualizado_em: new Date().toISOString(),
        })
        .select()
        .single()

      if (error) {
        falhas += 1
      } else {
        criadas += 1
        await registrarAuditoria({
          perfil: perfilLogado,
          tabela: 'instituicoes',
          registroId: instCriada?.id,
          acao: 'IMPORTACAO_XLSX',
          campo: 'INSTITUICAO',
          valorNovo: `${d.nome} (${d.sigla} - ${d.uf})`,
        })
      }
    }

    setImportandoMassa(false)
    setPrevisaoImportacao(null)
    setItensTriagemInstituicoes([])
    setMensagem(`Importação concluída: ${criadas} instituição(ões) cadastrada(s)${falhas > 0 ? `, ${falhas} falha(s)` : ''}.`)
    await carregarDados()
  }

  function iniciarEdicao(inst) {
    setEditandoId(inst.id)
    setInstOriginal(inst)
    setForm({
      nome: (inst.nome || '').toUpperCase(),
      sigla: (inst.sigla || '').toUpperCase(),
      uf: (inst.uf || '').toUpperCase(),
      municipio: (inst.municipio || '').toUpperCase(),
      regional_saude_id: inst.regional_saude_id || '',
      ativa: inst.ativa !== false,
      limite_viaturas: String(inst.limite_viaturas ?? 50),
      limite_usuarios: String(inst.limite_usuarios ?? 300),
      routing_enabled: Boolean(inst.routing_enabled),
      routing_mode: inst.routing_mode || 'OSRM_DEFAULT',
      routing_url: inst.routing_url || inst.routing_endpoint_url || '',
      routing_timeout_ms: String(inst.routing_timeout_ms ?? 3000),
      observacoes_plataforma: inst.observacoes_plataforma || '',
    })
    setErro('')
    setMensagem('')
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setInstOriginal(null)
    setForm(FORM_INSTITUICAO_INICIAL)
    setErro('')
  }

  async function handleSalvarInstituicao(e) {
    e.preventDefault()
    if (!isMaster) return
    setErro('')
    setMensagem('')
    setSalvando(true)

    const urlLimpa = (form.routing_url || '').trim()
    const payload = {
      nome: form.nome.trim().toUpperCase(),
      sigla: form.sigla.trim().toUpperCase() || null,
      uf: form.uf.trim().toUpperCase() || null,
      municipio: form.municipio.trim().toUpperCase() || null,
      regional_saude_id: form.regional_saude_id || null,
      ativa: Boolean(form.ativa),
      limite_viaturas: Math.max(1, parseInt(form.limite_viaturas, 10) || 50),
      limite_usuarios: Math.max(1, parseInt(form.limite_usuarios, 10) || 300),
      routing_enabled: Boolean(form.routing_enabled),
      routing_mode: form.routing_enabled
        ? form.routing_mode === 'CENTRAL_SERVER'
          ? 'CENTRAL_SERVER'
          : 'INSTITUTION_URL'
        : 'OSRM_DEFAULT',
      routing_url: urlLimpa || null,
      routing_endpoint_url: urlLimpa || null,
      routing_timeout_ms: Math.max(500, parseInt(form.routing_timeout_ms, 10) || 3000),
      observacoes_plataforma: (form.observacoes_plataforma || '').trim() || null,
      atualizado_em: new Date().toISOString(),
    }

    if (editandoId) {
      const { error } = await supabase
        .from('instituicoes')
        .update(payload)
        .eq('id', editandoId)

      if (error) {
        setErro(`Erro ao atualizar instituição: ${error.message}`)
      } else {
        const resAud = await registrarAlteracoesEmLote({
          perfil: perfilLogado,
          tabela: 'instituicoes',
          registroId: editandoId,
          anterior: instOriginal,
          novo: payload,
          campos: ['nome', 'sigla', 'regional_saude_id', 'ativa', 'routing_enabled', 'routing_mode', 'routing_url'],
        })
        if (!resAud.ok) {
          setErro('Instituição atualizada, mas houve falha parcial na gravação da auditoria.')
        }
        setMensagem(`Instituição "${payload.nome}" atualizada.`)
        cancelarEdicao()
        await carregarDados()
      }
    } else {
      const { data, error } = await supabase
        .from('instituicoes')
        .insert(payload)
        .select()
        .single()

      if (error) {
        setErro(`Erro ao cadastrar instituição: ${error.message}`)
      } else {
        const resAud = await registrarAuditoria({
          perfil: perfilLogado,
          tabela: 'instituicoes',
          registroId: data?.id,
          acao: 'CRIACAO',
          campo: 'INSTITUICAO',
          valorNovo: `${payload.nome} (${payload.routing_mode}: ${payload.routing_url || 'PADRÃO'})`,
        })
        if (!resAud.ok) {
          setErro('Instituição cadastrada, mas houve falha ao gravar auditoria.')
        }
        setMensagem(`Instituição "${payload.nome}" cadastrada.`)
        setForm(FORM_INSTITUICAO_INICIAL)
        if (data?.id) setInstituicaoGestaoVtrsId(data.id)
        await carregarDados()
      }
    }

    setSalvando(false)
  }

  async function handleVincularRecursoInstituicao(e) {
    e.preventDefault()
    if (!isMaster || !instituicaoGestaoVtrsId || !viaturaSelecionadaParaVincular || operacaoVinculoEmAndamento) return
    setOperacaoVinculoEmAndamento(true)
    setSalvando(true)
    setErro('')
    setMensagem('')

    try {
      const vtr = viaturas.find((v) => v.id === viaturaSelecionadaParaVincular)
      if (!vtr) {
        return
      }

      const { error } = await supabase
        .from('viaturas')
        .update({
          instituicao_id: instituicaoGestaoVtrsId,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', vtr.id)

      if (error) {
        setErro(`Erro ao vincular viatura ${vtr.prefixo}: ${error.message}`)
      } else {
        const instAlvo = instituicoes.find((i) => i.id === instituicaoGestaoVtrsId)
        const resAud = await registrarAuditoria({
          perfil: perfilLogado,
          tabela: 'viaturas',
          registroId: vtr.id,
          acao: 'EDICAO',
          campo: 'INSTITUICAO_VTR',
          valorAnterior: vtr.instituicao_id || 'SEM_INSTITUICAO',
          valorNovo: instAlvo ? `${instAlvo.sigla || instAlvo.nome} (${vtr.prefixo})` : instituicaoGestaoVtrsId,
        })
        if (!resAud.ok) {
          setErro('Vínculo salvo, mas houve falha na gravação da auditoria.')
        }
        setViaturaSelecionadaParaVincular('')
        setMensagem(`Recurso ${vtr.prefixo} vinculado com sucesso.`)
        await carregarDados()
      }
    } finally {
      setOperacaoVinculoEmAndamento(false)
      setSalvando(false)
    }
  }

  function solicitarConfirmacaoDesvinculo(vtr) {
    if (!isMaster || !vtr || operacaoVinculoEmAndamento || salvando) return
    const instAlvo = instituicoes.find((i) => i.id === instituicaoGestaoVtrsId)
    setConfirmacaoDesvinculo({
      etapa: 1,
      vtr,
      nomeInstituicao: instAlvo ? (instAlvo.sigla ? `${instAlvo.sigla} - ${instAlvo.nome}` : instAlvo.nome) : 'INSTITUIÇÃO SELECIONADA',
    })
  }

  function fecharConfirmacaoDesvinculo() {
    if (operacaoVinculoEmAndamento) return
    setConfirmacaoDesvinculo(null)
  }

  function avancarParaSegundaConfirmacaoDesvinculo() {
    if (operacaoVinculoEmAndamento) return
    setConfirmacaoDesvinculo((prev) => (prev ? { ...prev, etapa: 2 } : null))
  }

  async function handleDesvincularRecursoInstituicao(vtr) {
    if (!isMaster || !vtr || operacaoVinculoEmAndamento) return
    setOperacaoVinculoEmAndamento(true)
    setSalvando(true)
    setErro('')
    setMensagem('')
    try {
      const { error } = await supabase
        .from('viaturas')
        .update({
          instituicao_id: null,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', vtr.id)

      if (!error) {
        const resAud = await registrarAuditoria({
          perfil: perfilLogado,
          tabela: 'viaturas',
          registroId: vtr.id,
          acao: 'EDICAO',
          campo: 'INSTITUICAO_VTR',
          valorAnterior: vtr.instituicao_id,
          valorNovo: 'SEM_INSTITUICAO',
        })
        if (!resAud.ok) {
          setErro('Desvínculo salvo, mas houve falha na gravação da auditoria.')
        }
        setMensagem(`Vínculo da viatura ${vtr.prefixo} removido.`)
        setConfirmacaoDesvinculo(null)
        await carregarDados()
      } else {
        setErro(`Erro ao desvincular viatura ${vtr.prefixo}: ${error.message}`)
        setConfirmacaoDesvinculo(null)
      }
    } finally {
      setOperacaoVinculoEmAndamento(false)
      setSalvando(false)
    }
  }

  if (!isMaster) {
    return (
      <div className="bg-qth-card border border-red-500/40 rounded-xl p-6 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-red-400 mx-auto" />
        <p className="text-sm font-extrabold text-white uppercase">Acesso Restrito ao Proprietário da Plataforma</p>
        <p className="text-xs text-slate-400">Este painel é exclusivo do administrador master do sistema.</p>
      </div>
    )
  }

  const recursosDaInstituicaoSelecionada = viaturas.filter(
    (v) => v.instituicao_id === instituicaoGestaoVtrsId
  )

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSalvarInstituicao}
        className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-qth-orange flex items-center gap-2 uppercase">
            <Building2 className="w-4 h-4" />
            {editandoId ? `Editando Instituição: ${form.nome}` : 'Cadastrar Instituição & Servidor de Roteamento'}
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
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Nome da Instituição <span className="text-qth-orange">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="EX: INSTITUIÇÃO REGIONAL DE SAÚDE"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value.toUpperCase() })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Sigla
            </label>
            <input
              type="text"
              placeholder="EX: INST-01"
              value={form.sigla}
              onChange={(e) => setForm({ ...form, sigla: e.target.value.toUpperCase() })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase"
            />
          </div>

          <div className="flex items-end">
            <label className="flex items-center gap-2 bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-bold text-white w-full cursor-pointer">
              <input
                type="checkbox"
                checked={form.ativa}
                onChange={(e) => setForm({ ...form, ativa: e.target.checked })}
              />
              <span>INSTITUIÇÃO ATIVA</span>
            </label>
          </div>

          <SelectPesquisavel
            label="UF Sede"
            opcoes={listaEstados}
            valor={form.uf}
            onChange={(uf) => setForm({ ...form, uf, municipio: '', regional_saude_id: '' })}
          />

          <SelectPesquisavel
            label="Município Sede"
            opcoes={listaCidades}
            valor={form.municipio}
            permiteTextoLivre={true}
            onChange={(cid) => setForm({ ...form, municipio: cid })}
          />

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Regional de Saúde (Mesma UF)
            </label>
            <select
              value={form.regional_saude_id}
              onChange={(e) => setForm({ ...form, regional_saude_id: e.target.value })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase"
            >
              <option value="">SELECIONE A REGIONAL DE SAÚDE (OPCIONAL)</option>
              {regionaisDaUf.map((reg) => (
                <option key={reg.id} value={reg.id}>
                  {reg.uf} — {reg.codigo ? `${reg.codigo} • ` : ''}
                  {reg.nome}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Limite de Viaturas
            </label>
            <input
              type="number"
              min={1}
              value={form.limite_viaturas}
              onChange={(e) => setForm({ ...form, limite_viaturas: e.target.value })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Limite de Usuários
            </label>
            <input
              type="number"
              min={1}
              value={form.limite_usuarios}
              onChange={(e) => setForm({ ...form, limite_usuarios: e.target.value })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white"
            />
          </div>
        </div>

        {/* Bloco individual de servidor de roteamento da instituição */}
        <div className="bg-qth-bg/75 border border-sky-500/35 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-sky-300 uppercase flex items-center gap-1.5">
              <Server className="w-4 h-4" />
              Servidor de Roteamento Individual desta Instituição
            </span>

            <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={form.routing_enabled}
                onChange={(e) => setForm({ ...form, routing_enabled: e.target.checked })}
              />
              <span>USAR SERVIDOR CONFIGURADO</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                Origem do Servidor
              </label>
              <select
                disabled={!form.routing_enabled}
                value={form.routing_mode === 'CENTRAL_SERVER' ? 'CENTRAL_SERVER' : 'INSTITUTION_URL'}
                onChange={(e) => setForm({ ...form, routing_mode: e.target.value })}
                className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase disabled:opacity-50"
              >
                <option value="INSTITUTION_URL">SERVIDOR PRÓPRIO DA INSTITUIÇÃO</option>
                <option value="CENTRAL_SERVER">SERVIDOR CENTRAL PRÓPRIO</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                Link / URL do Servidor de Rotas
              </label>
              <input
                type="text"
                disabled={!form.routing_enabled}
                placeholder="EX: https://rotas-instituicao.dominio.com.br"
                value={form.routing_url}
                onChange={(e) => setForm({ ...form, routing_url: e.target.value })}
                className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                Timeout (ms)
              </label>
              <input
                type="number"
                min={500}
                step={100}
                disabled={!form.routing_enabled}
                value={form.routing_timeout_ms}
                onChange={(e) => setForm({ ...form, routing_timeout_ms: e.target.value })}
                className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
            Observações Internas da Plataforma
          </label>
          <input
            type="text"
            placeholder="EX: SERVIDOR DEDICADO NA REDE LOCAL / CONTRATO ATIVO..."
            value={form.observacoes_plataforma}
            onChange={(e) => setForm({ ...form, observacoes_plataforma: e.target.value })}
            className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs text-white"
          />
        </div>

        {erro && (
          <p className="text-xs text-red-400 bg-qth-red/15 border border-qth-red/40 p-2 rounded-lg">
            {erro}
          </p>
        )}
        {mensagem && (
          <p className="text-xs text-green-300 bg-green-950/40 border border-green-500/40 p-2 rounded-lg">
            {mensagem}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={salvando}
            className="bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
          >
            {editandoId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {salvando ? 'SALVANDO...' : editandoId ? 'SALVAR INSTITUIÇÃO' : 'CADASTRAR INSTITUIÇÃO'}
          </button>
        </div>
      </form>

      {/* Lista de Instituições Cadastradas + Filtros + Exportação + Importação .XLSX */}
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-white uppercase">
            Instituições Cadastradas ({instituicoesFiltradas.length} de {instituicoes.length})
          </h3>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarInstituicoes('CSV')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-sky-300" />
              CSV
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarInstituicoes('EXCEL')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
              EXCEL
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarInstituicoes('WORD')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-blue-300" />
              WORD
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarInstituicoes('PDF')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 text-amber-300" />
              PDF / IMPRIMIR
            </button>

            <button
              type="button"
              onClick={handleBaixarModeloInstituicoes}
              className="bg-sky-950/70 hover:bg-sky-900 text-sky-200 border border-sky-500/40 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              MODELO .XLSX
            </button>
            <label className="bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/40 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              IMPORTAR .XLSX
              <input
                type="file"
                accept=".xlsx"
                onChange={handleSelecionarArquivoXlsxInstituicoes}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="bg-qth-bg/65 border border-slate-700/70 rounded-xl p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={buscaTexto}
                onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
                placeholder="PESQUISAR POR NOME, SIGLA, MUNICÍPIO, REGIONAL OU ROTA..."
                className="w-full bg-qth-card border border-slate-600 rounded-lg pl-9 pr-3 py-2 text-xs font-semibold text-white placeholder-slate-500 uppercase focus:outline-none focus:border-qth-orange"
              />
            </div>

            <select
              value={filtroUf}
              onChange={(e) => setFiltroUf(e.target.value)}
              className="w-full bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
            >
              <option value="">TODAS AS UFS</option>
              {listaEstados.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <select
                value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value)}
                className="flex-1 bg-qth-card border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
              >
                <option value="TODAS">TODAS ({instituicoes.length})</option>
                <option value="ATIVAS">SOMENTE ATIVAS</option>
                <option value="INATIVAS">SOMENTE INATIVAS</option>
              </select>

              {temFiltroAtivo && (
                <button
                  type="button"
                  onClick={limparFiltrosInstituicoes}
                  className="bg-slate-800 hover:bg-slate-700 text-qth-orange border border-slate-600 p-2 rounded-lg text-xs cursor-pointer"
                  title="Limpar filtros"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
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
        </div>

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
                    setItensTriagemInstituicoes([])
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  DESCARTAR
                </button>
                <button
                  type="button"
                  disabled={importandoMassa || previsaoImportacao.validas.length === 0}
                  onClick={handleConfirmarImportacaoMassaInstituicoes}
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

        {itensTriagemInstituicoes.length > 0 && (
          <TriagemImportacaoMassa
            escopo="instituicoes"
            itens={itensTriagemInstituicoes}
            perfil={perfilLogado}
            onAlterarItens={setItensTriagemInstituicoes}
            onItemSalvo={({ item, restantes }) => {
              carregarDados()
              setMensagem(
                `Linha ${item?.linha} da instituição salva no banco (${restantes} pendente(s) na triagem).`
              )
            }}
            onFechar={() => setItensTriagemInstituicoes([])}
          />
        )}

        {carregando ? (
          <p className="text-xs text-slate-400">Carregando instituições...</p>
        ) : instituicoesFiltradas.length === 0 ? (
          <p className="text-xs text-slate-400">Nenhuma instituição encontrada com os filtros atuais.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {instituicoesFiltradas.map((inst) => {
              const qtdVtrs = viaturas.filter((v) => v.instituicao_id === inst.id).length
              const urlExibida = inst.routing_url || inst.routing_endpoint_url
              const regLabel = inst.regional_saude_id ? mapaRegionais[inst.regional_saude_id] : ''
              return (
                <div
                  key={inst.id}
                  className="bg-qth-bg/75 border border-slate-700 rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-extrabold text-white uppercase">
                          {inst.nome}
                        </span>
                        {inst.sigla && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200">
                            {inst.sigla}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 uppercase">
                        {inst.municipio || '—'}{inst.uf ? ` - ${inst.uf}` : ''} • {qtdVtrs} RECURSO(S) VINCULADO(S)
                      </p>
                      {regLabel && (
                        <p className="text-[11px] text-amber-300 mt-0.5">
                          REGIONAL: {regLabel}
                        </p>
                      )}
                      <p className="text-[11px] text-sky-300 mt-1 break-all">
                        ROTA:{' '}
                        {inst.routing_enabled && urlExibida
                          ? `${inst.routing_mode} (${urlExibida})`
                          : 'PADRÃO (OSRM_DEFAULT)'}
                      </p>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 shrink-0 ${
                        inst.ativa !== false
                          ? 'bg-qth-green/20 text-green-300 border-qth-green/50'
                          : 'bg-qth-red/20 text-red-300 border-qth-red/50'
                      }`}
                    >
                      {inst.ativa !== false ? (
                        <>
                          <ShieldCheck className="w-3 h-3" /> ATIVA
                        </>
                      ) : (
                        <>
                          <ShieldAlert className="w-3 h-3" /> INATIVA
                        </>
                      )}
                    </span>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => iniciarEdicao(inst)}
                      className="px-2.5 py-1 rounded-lg bg-qth-blue/20 hover:bg-qth-blue text-blue-300 hover:text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> EDITAR
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Vínculo de Recursos (Viaturas) por Instituição */}
      {instituicoes.length > 0 && (
        <div className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-3">
          <h3 className="text-xs font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
            <Truck className="w-4 h-4" />
            Disponibilizar / Vincular Recursos (Viaturas) à Instituição
          </h3>

          <form onSubmit={handleVincularRecursoInstituicao} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                Instituição
              </label>
              <select
                value={instituicaoGestaoVtrsId}
                onChange={(e) => setInstituicaoGestaoVtrsId(e.target.value)}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase"
              >
                {instituicoes.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {(inst.sigla ? `${inst.sigla} - ` : '') + inst.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-300 mb-1 uppercase">
                Recurso / Viatura
              </label>
              <select
                value={viaturaSelecionadaParaVincular}
                onChange={(e) => setViaturaSelecionadaParaVincular(e.target.value)}
                className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase"
              >
                <option value="">SELECIONE UMA VIATURA...</option>
                {viaturas.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.prefixo} ({v.tipo})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={salvando || operacaoVinculoEmAndamento || !instituicaoGestaoVtrsId || !viaturaSelecionadaParaVincular}
              className="bg-qth-orange hover:bg-orange-600 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-lg text-xs cursor-pointer"
            >
              VINCULAR RECURSO
            </button>
          </form>

          <div className="space-y-1.5 pt-2">
            <p className="text-[11px] font-bold text-slate-300 uppercase">
              Recursos Disponíveis para a Instituição Selecionada ({recursosDaInstituicaoSelecionada.length}):
            </p>
            {recursosDaInstituicaoSelecionada.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhum recurso vinculado a esta instituição ainda.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {recursosDaInstituicaoSelecionada.map((v) => (
                  <div
                    key={v.id}
                    className="bg-qth-bg/80 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs flex items-center gap-2"
                  >
                    <span className="font-extrabold text-white uppercase">{v.prefixo}</span>
                    <span className="text-[10px] text-slate-400 uppercase">{v.tipo}</span>
                    <button
                      type="button"
                      disabled={salvando || operacaoVinculoEmAndamento}
                      onClick={() => solicitarConfirmacaoDesvinculo(v)}
                      className="text-red-400 hover:text-red-200 cursor-pointer"
                      title="Desvincular recurso da instituição"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Duplo Modal de Confirmação ao Clicar no X de Desvincular */}
      {confirmacaoDesvinculo && confirmacaoDesvinculo.etapa === 1 && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-qth-card border border-slate-600 rounded-xl max-w-md w-full p-4 space-y-4 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-qth-orange shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-extrabold text-white uppercase">
                  Confirmar Desvinculação de Recurso
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Você quer realmente desvincular o recurso{' '}
                  <strong className="text-white uppercase">
                    {confirmacaoDesvinculo.vtr?.prefixo} ({confirmacaoDesvinculo.vtr?.tipo})
                  </strong>{' '}
                  da instituição{' '}
                  <strong className="text-qth-orange uppercase">
                    {confirmacaoDesvinculo.nomeInstituicao}
                  </strong>
                  ?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-700/70">
              <button
                type="button"
                disabled={operacaoVinculoEmAndamento}
                onClick={fecharConfirmacaoDesvinculo}
                className="px-3.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                NÃO
              </button>
              <button
                type="button"
                disabled={operacaoVinculoEmAndamento}
                onClick={avancarParaSegundaConfirmacaoDesvinculo}
                className="px-3.5 py-1.5 rounded-lg bg-qth-orange hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
              >
                SIM
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmacaoDesvinculo && confirmacaoDesvinculo.etapa === 2 && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-qth-card border border-red-500/60 rounded-xl max-w-md w-full p-4 space-y-4 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 className="text-sm font-extrabold text-red-300 uppercase">
                  Alerta de Alteração no Banco de Dados
                </h4>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Ao confirmar, o sistema irá reescrever o vínculo do recurso{' '}
                  <strong className="text-white uppercase">
                    {confirmacaoDesvinculo.vtr?.prefixo}
                  </strong>{' '}
                  no banco de dados, removendo a associação com{' '}
                  <strong className="text-white uppercase">
                    {confirmacaoDesvinculo.nomeInstituicao}
                  </strong>{' '}
                  e deixando o recurso sem instituição vinculada.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-700/70">
              <button
                type="button"
                disabled={operacaoVinculoEmAndamento}
                onClick={fecharConfirmacaoDesvinculo}
                className="px-3.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                CANCELAR
              </button>
              <button
                type="button"
                disabled={operacaoVinculoEmAndamento || salvando}
                onClick={() => handleDesvincularRecursoInstituicao(confirmacaoDesvinculo.vtr)}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {operacaoVinculoEmAndamento ? 'DESVINCULANDO...' : 'CONFIRMAR'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
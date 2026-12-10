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
  MapPin,
  Plus,
  Edit3,
  Save,
  X,
  Search,
  Power,
  ShieldAlert,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Printer,
  Calendar,
} from 'lucide-react'

const FORM_INICIAL = {
  uf: '',
  codigo: '',
  nome: '',
  municipio_sede: '',
  municipios: [],
  ativa: true,
}

function normalizarListaMunicipios(raw) {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw
        .map((m) => String(m || '').trim().toUpperCase())
        .filter(Boolean)
    )
  ).sort()
}

function extrairPrefixoNomeRegional(nomeCompleto, municipioSede) {
  const nome = String(nomeCompleto || '').trim().toUpperCase()
  const sede = String(municipioSede || '').trim().toUpperCase()
  if (!nome || !sede) return nome
  const sufixoHifen = ` - ${sede}`
  if (nome.endsWith(sufixoHifen)) {
    return nome.slice(0, -sufixoHifen.length).trim()
  }
  return nome
}

function montarNomeCompletoRegional(nomeBase, municipioSede) {
  const prefixo = extrairPrefixoNomeRegional(nomeBase, municipioSede)
  const sede = String(municipioSede || '').trim().toUpperCase()
  if (!prefixo) return ''
  if (!sede) return prefixo
  return `${prefixo} - ${sede}`
}

function extrairChaveDataIsoRegional(reg) {
  const raw = reg?.atualizado_em || reg?.criado_em || ''
  if (!raw) return ''
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export default function PainelRegionaisSaude({ perfil }) {
  const [regionais, setRegionais] = useState([])
  const [instituicoes, setInstituicoes] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [form, setForm] = useState(FORM_INICIAL)
  const [municipioCandidato, setMunicipioCandidato] = useState('')
  const [editandoId, setEditandoId] = useState(null)
  const [regionalOriginal, setRegionalOriginal] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [alternandoRegionalId, setAlternandoRegionalId] = useState(null)
  const [erro, setErro] = useState('')
  const [buscaTexto, setBuscaTexto] = useState('')
  const [filtroUf, setFiltroUf] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('TODAS')
  const [dataUnica, setDataUnica] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')

  // Exportação interna, importação em massa .xlsx e fila de triagem
  const [exportandoFormato, setExportandoFormato] = useState('')
  const [mensagemRelatorio, setMensagemRelatorio] = useState('')
  const [previsaoImportacao, setPrevisaoImportacao] = useState(null)
  const [itensTriagemRegionais, setItensTriagemRegionais] = useState([])
  const [importandoMassa, setImportandoMassa] = useState(false)

  const isMaster = Boolean(perfil?.is_platform_owner)

  const listaEstados = useMemo(
    () => (cidadesData?.estados || []).map((e) => e.sigla.toUpperCase()).sort(),
    []
  )

  const municipiosOcupadosNaUf = useMemo(() => {
    const ufAtual = String(form.uf || '').trim().toUpperCase()
    const mapa = new Map()
    if (!ufAtual) return mapa

    for (const reg of regionais) {
      if (editandoId && reg.id === editandoId) continue
      if (String(reg.uf || '').trim().toUpperCase() !== ufAtual) continue

      const lista = normalizarListaMunicipios(reg.municipios)
      const sede = String(reg.municipio_sede || '').trim().toUpperCase()
      if (sede && !lista.includes(sede)) lista.push(sede)

      for (const mun of lista) {
        if (!mapa.has(mun)) {
          mapa.set(mun, reg.nome || 'OUTRA REGIONAL')
        }
      }
    }
    return mapa
  }, [regionais, form.uf, editandoId])

  const municipiosLivresDaUf = useMemo(() => {
    const est = (cidadesData?.estados || []).find(
      (e) => e.sigla.toUpperCase() === (form.uf || '').toUpperCase()
    )
    const todos = est ? est.cidades.map((c) => c.toUpperCase()).sort() : []
    return todos.filter((m) => !municipiosOcupadosNaUf.has(m))
  }, [form.uf, municipiosOcupadosNaUf])

  const opcoesMunicipiosDisponiveis = useMemo(() => {
    const atuais = new Set(normalizarListaMunicipios(form.municipios))
    if (form.municipio_sede) atuais.add(form.municipio_sede)
    return municipiosLivresDaUf.filter((m) => !atuais.has(m))
  }, [municipiosLivresDaUf, form.municipios, form.municipio_sede])

  const listaParticipantesExibicao = useMemo(() => {
    const base = normalizarListaMunicipios(form.municipios)
    const sede = String(form.municipio_sede || '').trim().toUpperCase()
    if (sede && !base.includes(sede)) {
      return [...base, sede].sort()
    }
    return base
  }, [form.municipios, form.municipio_sede])

  const previaNomeRegional = useMemo(
    () => montarNomeCompletoRegional(form.nome, form.municipio_sede),
    [form.nome, form.municipio_sede]
  )

  const contagemInstituicoesPorRegional = useMemo(() => {
    const mapa = {}
    for (const inst of instituicoes) {
      if (inst?.regional_saude_id) {
        mapa[inst.regional_saude_id] = (mapa[inst.regional_saude_id] || 0) + 1
      }
    }
    return mapa
  }, [instituicoes])

  useEffect(() => {
    if (!isMaster) {
      setCarregando(false)
      return
    }

    carregarDados()

    const channel = supabase
      .channel('regionais-saude-realtime')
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
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [isMaster])

  async function carregarDados() {
    const [{ data: dataReg, error: errReg }, { data: dataInst }] = await Promise.all([
      supabase
        .from('regionais_saude')
        .select('*')
        .order('uf', { ascending: true })
        .order('nome', { ascending: true }),
      supabase.from('instituicoes').select('id, nome, sigla, uf, regional_saude_id'),
    ])

    if (!errReg && dataReg) setRegionais(dataReg)
    if (dataInst) setInstituicoes(dataInst)
    setCarregando(false)
  }

  function handleSelecionarMunicipioSede(novoSede) {
    setErro('')
    const sedeLimpa = String(novoSede || '').trim().toUpperCase()
    if (!sedeLimpa) {
      setForm((prev) => ({ ...prev, municipio_sede: '' }))
      return
    }

    const regionalConflito = municipiosOcupadosNaUf.get(sedeLimpa)
    if (regionalConflito) {
      setErro(`O município ${sedeLimpa} já está cadastrado na Regional "${regionalConflito}".`)
      return
    }

    const sedeAnterior = String(form.municipio_sede || '').trim().toUpperCase()
    const semSedeAnterior = normalizarListaMunicipios(form.municipios).filter(
      (m) => m !== sedeAnterior
    )
    const novaLista = semSedeAnterior.includes(sedeLimpa)
      ? semSedeAnterior
      : [...semSedeAnterior, sedeLimpa].sort()

    setForm((prev) => ({
      ...prev,
      municipio_sede: sedeLimpa,
      municipios: novaLista,
    }))
    if (municipioCandidato === sedeLimpa) {
      setMunicipioCandidato('')
    }
  }

  function handleAdicionarMunicipio() {
    setErro('')
    const munLimpo = String(municipioCandidato || '').trim().toUpperCase()
    if (!munLimpo) {
      setErro('Selecione um município da lista para adicionar à Regional.')
      return
    }

    const regionalConflito = municipiosOcupadosNaUf.get(munLimpo)
    if (regionalConflito) {
      setErro(`O município ${munLimpo} já pertence à Regional "${regionalConflito}".`)
      return
    }

    const listaAtual = listaParticipantesExibicao
    if (listaAtual.includes(munLimpo)) {
      setErro(`O município ${munLimpo} já está incluído nesta Regional.`)
      return
    }

    const novaLista = [...listaAtual, munLimpo].sort()
    setForm((prev) => ({
      ...prev,
      municipios: novaLista,
    }))
    setMunicipioCandidato('')
  }

  function handleRemoverMunicipio(mun) {
    const munLimpo = String(mun || '').trim().toUpperCase()
    if (munLimpo === form.municipio_sede) {
      setErro('Altere o Município Sede no campo superior antes de removê-lo.')
      return
    }
    const restante = listaParticipantesExibicao.filter((m) => m !== munLimpo)
    setForm((prev) => ({
      ...prev,
      municipios: restante,
    }))
  }

  function iniciarEdicao(reg) {
    const listaMun = normalizarListaMunicipios(reg.municipios)
    const sedeLimpa = String(reg.municipio_sede || '').trim().toUpperCase()
    const municipiosComSede =
      sedeLimpa && !listaMun.includes(sedeLimpa)
        ? [...listaMun, sedeLimpa].sort()
        : listaMun

    setEditandoId(reg.id)
    setRegionalOriginal({ ...reg })
    setForm({
      uf: (reg.uf || '').toUpperCase(),
      codigo: (reg.codigo || '').toUpperCase(),
      nome: extrairPrefixoNomeRegional(reg.nome, sedeLimpa),
      municipio_sede: sedeLimpa,
      municipios: municipiosComSede,
      ativa: reg.ativa !== false,
    })
    setMunicipioCandidato('')
    setErro('')
  }

  function cancelarEdicao() {
    setEditandoId(null)
    setRegionalOriginal(null)
    setForm(FORM_INICIAL)
    setMunicipioCandidato('')
    setErro('')
  }

  async function handleSalvar(e) {
    e.preventDefault()
    if (!isMaster) return
    setErro('')

    const ufLimpa = form.uf.trim().toUpperCase()
    const codigoLimpo = form.codigo.trim().toUpperCase()
    const sedeLimpa = form.municipio_sede.trim().toUpperCase()
    const nomeCompleto = montarNomeCompletoRegional(form.nome, sedeLimpa)
    const listaBase = normalizarListaMunicipios(form.municipios)
    const municipiosFinais =
      sedeLimpa && !listaBase.includes(sedeLimpa)
        ? [...listaBase, sedeLimpa].sort()
        : listaBase

    if (ufLimpa.length !== 2) {
      setErro('Selecione uma UF válida.')
      return
    }
    if (!form.nome.trim()) {
      setErro('Informe o nome da Regional de Saúde.')
      return
    }
    if (!sedeLimpa) {
      setErro('Selecione o Município Sede da Regional de Saúde.')
      return
    }
    if (municipiosFinais.length === 0) {
      setErro('Adicione ao menos um município que compõe a Regional de Saúde.')
      return
    }

    for (const mun of municipiosFinais) {
      const regExistente = municipiosOcupadosNaUf.get(mun)
      if (regExistente) {
        setErro(
          `Não é permitido cadastrar o mesmo município em mais de uma Regional: ${mun} já pertence a "${regExistente}".`
        )
        return
      }
    }

    setSalvando(true)

    const payload = {
      uf: ufLimpa,
      codigo: codigoLimpo || null,
      nome: nomeCompleto,
      municipio_sede: sedeLimpa,
      municipios: municipiosFinais,
      ativa: Boolean(form.ativa),
      atualizado_em: new Date().toISOString(),
    }

    if (editandoId) {
      const { error } = await supabase
        .from('regionais_saude')
        .update(payload)
        .eq('id', editandoId)

      if (error) {
        setErro(`Erro ao atualizar Regional de Saúde: ${error.message}`)
      } else {
        const resAud = await registrarAlteracoesEmLote({
          perfil,
          tabela: 'regionais_saude',
          registroId: editandoId,
          anterior: regionalOriginal,
          novo: payload,
          campos: ['uf', 'codigo', 'nome', 'municipio_sede', 'municipios', 'ativa'],
        })
        if (!resAud.ok) {
          setErro('Regional atualizada, mas houve falha parcial na gravação da auditoria.')
        }
        cancelarEdicao()
        carregarDados()
      }
    } else {
      const { data, error } = await supabase
        .from('regionais_saude')
        .insert(payload)
        .select()
        .single()

      if (error) {
        setErro(`Erro ao cadastrar Regional de Saúde: ${error.message}`)
      } else {
        const resAud = await registrarAuditoria({
          perfil,
          tabela: 'regionais_saude',
          registroId: data?.id,
          acao: 'CRIACAO',
          campo: 'REGIONAL_SAUDE',
          valorNovo: `${ufLimpa} - ${nomeCompleto} (SEDE: ${sedeLimpa}, ${municipiosFinais.length} municípios)`,
        })
        if (!resAud.ok) {
          setErro('Regional cadastrada, mas houve falha ao gravar auditoria.')
        }
        setForm({ ...FORM_INICIAL, uf: ufLimpa })
        setMunicipioCandidato('')
        carregarDados()
      }
    }

    setSalvando(false)
  }

  async function handleAlternarAtiva(reg) {
    if (!isMaster || alternandoRegionalId === reg.id) return
    setAlternandoRegionalId(reg.id)
    try {
      const novoAtivo = !(reg.ativa !== false)
      const { error } = await supabase
        .from('regionais_saude')
        .update({
          ativa: novoAtivo,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', reg.id)

      if (error) {
        alert(`Não foi possível alterar status da Regional: ${error.message}`)
        return
      }

      const resAud = await registrarAuditoria({
        perfil,
        tabela: 'regionais_saude',
        registroId: reg.id,
        acao: 'EDICAO',
        campo: 'ativa',
        valorAnterior: String(reg.ativa !== false),
        valorNovo: String(novoAtivo),
      })
      if (!resAud.ok) {
        alert('Status da regional alterado, mas houve falha na gravação da auditoria.')
      }
      carregarDados()
    } finally {
      setAlternandoRegionalId(null)
    }
  }

  const regionaisFiltradas = useMemo(() => {
    const termo = buscaTexto.trim().toUpperCase()
    return regionais.filter((reg) => {
      const uf = (reg.uf || '').toUpperCase()
      const nome = (reg.nome || '').toUpperCase()
      const codigo = (reg.codigo || '').toUpperCase()
      const sede = (reg.municipio_sede || '').toUpperCase()
      const listaMun = normalizarListaMunicipios(reg.municipios)
      const ativa = reg.ativa !== false
      const dataIso = extrairChaveDataIsoRegional(reg)

      if (filtroUf && uf !== filtroUf) return false
      if (filtroStatus === 'ATIVAS' && !ativa) return false
      if (filtroStatus === 'INATIVAS' && ativa) return false
      if (dataUnica && dataIso !== dataUnica) return false
      if (dataInicio && (!dataIso || dataIso < dataInicio)) return false
      if (dataFim && (!dataIso || dataIso > dataFim)) return false

      if (termo) {
        const bate =
          uf.includes(termo) ||
          nome.includes(termo) ||
          codigo.includes(termo) ||
          sede.includes(termo) ||
          listaMun.some((m) => m.includes(termo))
        if (!bate) return false
      }
      return true
    })
  }, [regionais, buscaTexto, filtroUf, filtroStatus, dataUnica, dataInicio, dataFim])

  const filtrosResumoRegionais = useMemo(() => {
    const partes = []
    if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
    if (filtroUf) partes.push(`UF=${filtroUf}`)
    if (filtroStatus !== 'TODAS') partes.push(`Status=${filtroStatus}`)
    if (dataUnica) partes.push(`Data=${dataUnica}`)
    if (dataInicio || dataFim) partes.push(`Período=${dataInicio || 'Início'} a ${dataFim || 'Fim'}`)
    return partes.length > 0 ? partes.join(' | ') : 'TODAS AS REGIONAIS'
  }, [buscaTexto, filtroUf, filtroStatus, dataUnica, dataInicio, dataFim])

  const colunasRelatorioRegionais = useMemo(
    () => [
      { chave: 'uf', rotulo: 'UF' },
      { chave: 'codigo', rotulo: 'Código' },
      { chave: 'nome', rotulo: 'Regional de Saúde' },
      { chave: 'municipio_sede', rotulo: 'Município Sede' },
      { chave: 'qtd_municipios', rotulo: 'Qtd. Municípios' },
      { chave: 'municipios', rotulo: 'Municípios Participantes' },
      { chave: 'instituicoes', rotulo: 'Instituições' },
      { chave: 'ativa', rotulo: 'Ativa' },
    ],
    []
  )

  const linhasRelatorioRegionais = useMemo(() => {
    return regionaisFiltradas.map((reg) => {
      const listaMun = normalizarListaMunicipios(reg.municipios)
      return {
        uf: (reg.uf || '—').toUpperCase(),
        codigo: (reg.codigo || '—').toUpperCase(),
        nome: (reg.nome || '—').toUpperCase(),
        municipio_sede: (reg.municipio_sede || '—').toUpperCase(),
        qtd_municipios: String(listaMun.length),
        municipios: listaMun.length > 0 ? listaMun.join(', ') : '—',
        instituicoes: String(contagemInstituicoesPorRegional[reg.id] || 0),
        ativa: reg.ativa !== false ? 'SIM' : 'NÃO',
      }
    })
  }, [regionaisFiltradas, contagemInstituicoesPorRegional])

  async function handleExportarRegionais(formato) {
    setMensagemRelatorio('')
    setErro('')
    setExportandoFormato(formato)
    try {
      const params = {
        titulo: 'Relatório Interno de Regionais de Saúde',
        subtitulo: 'Divisão territorial, sedes e municípios abrangidos',
        tabelaAuditoria: 'regionais_saude',
        nomeArquivoBase: 'relatorio-regionais-qth',
        nomeAba: 'Regionais',
        colunas: colunasRelatorioRegionais,
        linhas: linhasRelatorioRegionais,
        filtrosResumo: filtrosResumoRegionais,
        perfil,
      }
      if (formato === 'CSV') await exportarRelatorioInternoCsv(params)
      else if (formato === 'EXCEL') await exportarRelatorioInternoExcel(params)
      else if (formato === 'WORD') await exportarRelatorioInternoWord(params)
      else if (formato === 'PDF') await exportarRelatorioInternoPdfImpressao(params)
      setMensagemRelatorio(`Relatório ${formato} exportado com ${linhasRelatorioRegionais.length} regional(is).`)
    } catch (err) {
      setErro(`Falha ao exportar ${formato}: ${err?.message || 'Erro inesperado'}`)
    } finally {
      setExportandoFormato('')
    }
  }

  async function handleBaixarModeloRegionais() {
    setMensagemRelatorio('')
    setErro('')
    try {
      await baixarModeloXlsxImportacao({ escopo: 'regionais', perfil })
      setMensagemRelatorio('Planilha modelo (.xlsx) de Regionais de Saúde baixada com restrições.')
    } catch (err) {
      setErro(`Erro ao gerar modelo .xlsx: ${err?.message || 'Erro inesperado'}`)
    }
  }

  async function handleSelecionarArquivoXlsxRegionais(e) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setMensagemRelatorio('')
    setErro('')
    try {
      const resultado = await lerEValidarArquivoXlsxMassa({ escopo: 'regionais', arquivo })
      const ocupadosPorUf = new Map()
      for (const reg of regionais) {
        const ufR = String(reg.uf || '').trim().toUpperCase()
        if (!ocupadosPorUf.has(ufR)) ocupadosPorUf.set(ufR, new Map())
        const subMap = ocupadosPorUf.get(ufR)
        const listaR = normalizarListaMunicipios(reg.municipios)
        const sedeR = String(reg.municipio_sede || '').trim().toUpperCase()
        if (sedeR && !listaR.includes(sedeR)) listaR.push(sedeR)
        for (const m of listaR) {
          if (!subMap.has(m)) subMap.set(m, reg.nome || 'OUTRA REGIONAL')
        }
      }

      const validasFiltradas = []
      const errosExtras = [...resultado.erros]

      for (const item of resultado.validas) {
        const d = item.dados
        const subMap = ocupadosPorUf.get(d.uf) || new Map()
        const conflitos = []
        const listaMun = normalizarListaMunicipios(d.municipios)
        const sedeMun = String(d.municipio_sede || '').trim().toUpperCase()
        const todosMun = sedeMun && !listaMun.includes(sedeMun) ? [...listaMun, sedeMun] : listaMun

        for (const m of todosMun) {
          if (subMap.has(m)) {
            conflitos.push(`${m} já pertence a "${subMap.get(m)}"`)
          }
        }

        if (conflitos.length > 0) {
          errosExtras.push({
            linha: item.linha,
            motivos: [`Conflito de município na UF ${d.uf}: ${conflitos.join(', ')}`],
          })
        } else {
          for (const m of todosMun) subMap.set(m, d.nome)
          ocupadosPorUf.set(d.uf, subMap)
          validasFiltradas.push({
            ...item,
            dados: {
              ...d,
              nome: montarNomeCompletoRegional(d.nome, sedeMun),
              municipios: todosMun,
            },
          })
        }
      }

      setPrevisaoImportacao({
        ...resultado,
        validas: validasFiltradas,
        erros: errosExtras,
      })
      const itensFila = criarItensTriagemImportacao({
        escopo: 'regionais',
        erros: errosExtras,
      })
      setItensTriagemRegionais(itensFila)
    } catch (err) {
      setPrevisaoImportacao(null)
      setItensTriagemRegionais([])
      setErro(`Erro ao ler planilha .xlsx: ${err?.message || 'Arquivo inválido'}`)
    }
  }

  async function handleConfirmarImportacaoMassaRegionais() {
    if (!previsaoImportacao || previsaoImportacao.validas.length === 0) return
    setImportandoMassa(true)
    setErro('')
    setMensagemRelatorio('')
    let criadas = 0
    let falhas = 0

    for (const item of previsaoImportacao.validas) {
      const d = item.dados
      const { data: regCriada, error } = await supabase
        .from('regionais_saude')
        .insert({
          uf: d.uf,
          codigo: d.codigo,
          nome: d.nome,
          municipio_sede: d.municipio_sede,
          municipios: d.municipios,
          ativa: d.ativa,
          atualizado_em: new Date().toISOString(),
        })
        .select()
        .single()

      if (error) {
        falhas += 1
      } else {
        criadas += 1
        await registrarAuditoria({
          perfil,
          tabela: 'regionais_saude',
          registroId: regCriada?.id,
          acao: 'IMPORTACAO_XLSX',
          campo: 'REGIONAL_SAUDE',
          valorNovo: `${d.uf} - ${d.nome} (${d.municipios.length} município(s))`,
        })
      }
    }

    setImportandoMassa(false)
    setPrevisaoImportacao(null)
    setItensTriagemRegionais([])
    setMensagemRelatorio(`Importação concluída: ${criadas} regional(is) cadastrada(s)${falhas > 0 ? `, ${falhas} falha(s)` : ''}.`)
    carregarDados()
  }

  if (!isMaster) {
    return (
      <div className="bg-qth-red/15 border border-qth-red/40 rounded-xl p-6 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-red-400 mx-auto" />
        <h2 className="text-sm font-extrabold text-red-300 uppercase">
          Acesso Restrito ao Gestor Master
        </h2>
        <p className="text-xs text-slate-300">
          Apenas o administrador geral da plataforma pode cadastrar ou alterar Regionais de Saúde.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSalvar}
        className="bg-qth-card border border-slate-700/70 rounded-xl p-4 space-y-3"
      >
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-sm font-extrabold text-qth-orange flex items-center gap-2 uppercase">
            <MapPin className="w-4 h-4" />
            {editandoId
              ? `Editando Regional de Saúde — ${previaNomeRegional || form.nome}`
              : 'Cadastrar Regional de Saúde por Estado (UF)'}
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

        <p className="text-[11px] text-slate-400">
          Selecione a UF, defina o Município Sede (que já entra como participante e compõe o nome da Regional) e adicione os demais municípios da Regional. Cada município pode pertencer a apenas uma Regional.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-2">
            <SelectPesquisavel
              label="Estado (UF)"
              opcoes={listaEstados}
              valor={form.uf}
              onChange={(val) => {
                setMunicipioCandidato('')
                setErro('')
                setForm({
                  ...form,
                  uf: val,
                  municipio_sede: '',
                  municipios: [],
                })
              }}
              required
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Código / Sigla
            </label>
            <input
              type="text"
              placeholder="EX: 12ª RS"
              value={form.codigo}
              onChange={(e) => setForm({ ...form, codigo: e.target.value.toUpperCase() })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-5">
            <label className="block text-[11px] font-bold text-slate-300 mb-1 uppercase">
              Nome da Regional de Saúde <span className="text-qth-orange">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="EX: 12ª REGIONAL DE SAUDE"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value.toUpperCase() })}
              className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <SelectPesquisavel
              label="Município Sede"
              opcoes={municipiosLivresDaUf}
              valor={form.municipio_sede}
              disabled={!form.uf}
              placeholder={form.uf ? 'SELECIONE A SEDE' : 'SELECIONE A UF'}
              onChange={handleSelecionarMunicipioSede}
              required
            />
          </div>

          {previaNomeRegional && (
            <div className="sm:col-span-2 lg:col-span-12 bg-qth-bg/60 border border-slate-700/70 rounded-lg px-3 py-1.5 text-[11px] text-slate-300">
              Nome final ao salvar:{' '}
              <strong className="text-qth-yellow">{previaNomeRegional}</strong>
            </div>
          )}

          {/* Adicionar Municípios Participantes da Regional */}
          <div className="sm:col-span-2 lg:col-span-12 bg-qth-bg/70 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-sky-300 uppercase">
                Municípios Participantes da Regional ({listaParticipantesExibicao.length}) • Sede:{' '}
                <strong className="text-qth-yellow">{form.municipio_sede || 'NÃO DEFINIDA'}</strong>
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
              <div className="flex-1">
                <SelectPesquisavel
                  label="Municípios que Fazem Parte da Regional"
                  opcoes={opcoesMunicipiosDisponiveis}
                  valor={municipioCandidato}
                  disabled={!form.uf}
                  placeholder={
                    form.uf
                      ? 'PESQUISE E SELECIONE UM MUNICÍPIO'
                      : 'SELECIONE A UF PRIMEIRO'
                  }
                  onChange={(val) => setMunicipioCandidato(String(val || '').toUpperCase())}
                />
              </div>

              <button
                type="button"
                disabled={!form.uf || !municipioCandidato}
                onClick={handleAdicionarMunicipio}
                className="bg-qth-blue hover:bg-blue-600 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-lg text-xs flex items-center justify-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                ADICIONAR MUNICÍPIO
              </button>
            </div>

            {listaParticipantesExibicao.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {listaParticipantesExibicao.map((mun) => {
                  const ehSede = form.municipio_sede === mun
                  return (
                    <div
                      key={mun}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                        ehSede
                          ? 'bg-amber-500/20 text-qth-yellow border-qth-yellow/60'
                          : 'bg-qth-card text-slate-200 border-slate-700'
                      }`}
                    >
                      <span>{mun}</span>
                      {ehSede ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-qth-yellow text-black font-extrabold">
                          SEDE
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRemoverMunicipio(mun)}
                          className="text-red-400 hover:text-red-200 cursor-pointer"
                          title="Remover município"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Selecione o Município Sede acima e adicione os demais municípios que compõem a Regional.
              </p>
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
              <span>Regional Ativa (disponível para vínculo das instituições da UF)</span>
            </label>

            <button
              type="submit"
              disabled={salvando}
              className="w-full sm:w-auto bg-qth-green hover:bg-green-700 disabled:opacity-50 text-white font-bold py-2 px-5 rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              {editandoId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {salvando
                ? 'SALVANDO...'
                : editandoId
                  ? 'SALVAR ALTERAÇÕES'
                  : 'CADASTRAR REGIONAL'}
            </button>
          </div>
        </div>

        {erro && (
          <p className="text-xs text-red-400 bg-qth-red/15 border border-qth-red/40 p-2 rounded-lg">
            {erro}
          </p>
        )}
      </form>

      {/* Filtros, Datas, Exportação e Importação .XLSX */}
      <div className="bg-qth-card border border-slate-700/70 rounded-xl p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={buscaTexto}
              onChange={(e) => setBuscaTexto(e.target.value.toUpperCase())}
              placeholder="PESQUISAR REGIONAL, SEDE, MUNICÍPIO OU UF..."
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
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
            className="w-full bg-qth-bg/80 border border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-white uppercase focus:outline-none focus:border-qth-orange"
          >
            <option value="TODAS">TODAS ({regionais.length})</option>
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
              Exportar ({linhasRelatorioRegionais.length}):
            </span>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarRegionais('CSV')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-sky-300" />
              CSV
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarRegionais('EXCEL')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
              EXCEL
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarRegionais('WORD')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-blue-300" />
              WORD
            </button>
            <button
              type="button"
              disabled={Boolean(exportandoFormato)}
              onClick={() => handleExportarRegionais('PDF')}
              className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5 text-amber-300" />
              PDF / IMPRIMIR
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleBaixarModeloRegionais}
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
                onChange={handleSelecionarArquivoXlsxRegionais}
                className="hidden"
              />
            </label>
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
                    setItensTriagemRegionais([])
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  DESCARTAR
                </button>
                <button
                  type="button"
                  disabled={importandoMassa || previsaoImportacao.validas.length === 0}
                  onClick={handleConfirmarImportacaoMassaRegionais}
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

        {itensTriagemRegionais.length > 0 && (
          <TriagemImportacaoMassa
            escopo="regionais"
            itens={itensTriagemRegionais}
            perfil={perfil}
            onAlterarItens={setItensTriagemRegionais}
            onItemSalvo={({ item, restantes }) => {
              carregarDados()
              setMensagemRelatorio(
                `Linha ${item?.linha} da regional salva no banco (${restantes} pendente(s) na triagem).`
              )
            }}
            onFechar={() => setItensTriagemRegionais([])}
          />
        )}
      </div>

      {carregando ? (
        <p className="text-xs text-slate-400 text-center py-6">CARREGANDO REGIONAIS DE SAÚDE...</p>
      ) : regionaisFiltradas.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-6">
          NENHUMA REGIONAL DE SAÚDE ENCONTRADA.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {regionaisFiltradas.map((reg) => {
            const ativa = reg.ativa !== false
            const qtdInst = contagemInstituicoesPorRegional[reg.id] || 0
            const listaMun = normalizarListaMunicipios(reg.municipios)
            const sede = String(reg.municipio_sede || '').trim().toUpperCase()

            return (
              <div
                key={reg.id}
                className={`bg-qth-card border rounded-xl p-3.5 flex flex-col justify-between gap-3 ${
                  ativa ? 'border-slate-700/70' : 'border-red-900/50 opacity-75'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-qth-orange/20 text-qth-orange border border-qth-orange/40">
                        {reg.uf}
                      </span>
                      {reg.codigo && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-600">
                          {reg.codigo}
                        </span>
                      )}
                    </div>

                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border uppercase ${
                        ativa
                          ? 'bg-qth-green/20 text-green-400 border-qth-green/50'
                          : 'bg-qth-red/20 text-red-400 border-qth-red/50'
                      }`}
                    >
                      {ativa ? 'ATIVA' : 'INATIVA'}
                    </span>
                  </div>

                  <p className="text-sm font-extrabold text-white leading-snug">{reg.nome}</p>

                  {sede && (
                    <p className="text-[11px] text-qth-yellow font-bold">
                      MUNICÍPIO SEDE: {sede}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-400">
                    Municípios ({listaMun.length}):{' '}
                    <strong className="text-slate-200">
                      {listaMun.length > 0 ? listaMun.join(', ') : 'Nenhum'}
                    </strong>
                  </p>

                  <p className="text-[11px] text-slate-400">
                    Instituições vinculadas: <strong className="text-slate-200">{qtdInst}</strong>
                  </p>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-700/60">
                  <button
                    type="button"
                    onClick={() => iniciarEdicao(reg)}
                    className="p-1.5 rounded-lg bg-qth-blue/20 hover:bg-qth-blue text-blue-300 hover:text-white transition-colors cursor-pointer"
                    title="Editar Regional"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    disabled={alternandoRegionalId === reg.id}
                    onClick={() => handleAlternarAtiva(reg)}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                      ativa
                        ? 'bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black'
                        : 'bg-qth-green/20 hover:bg-qth-green text-green-300 hover:text-white'
                    }`}
                    title={ativa ? 'Inativar Regional' : 'Reativar Regional'}
                  >
                    <Power className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
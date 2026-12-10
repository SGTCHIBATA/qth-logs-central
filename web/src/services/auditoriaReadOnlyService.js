import { supabase } from '../lib/supabase'

const CARGOS_AUTORIZADOS = new Set(['COORDENADOR', 'GESTOR'])

export function usuarioPodeAcessarAuditoria(perfil) {
  if (!perfil || perfil.ativo === false) return false
  const cargo = String(perfil.cargo || '').trim().toUpperCase()
  return CARGOS_AUTORIZADOS.has(cargo)
}

export function obterIdentidadeAuditor(perfil, session) {
  const nome =
    String(perfil?.nome_completo || '').trim() ||
    String(session?.user?.email || '').trim() ||
    'AUDITOR'
  const cargo = String(perfil?.cargo || '').trim().toUpperCase() || 'NÃO INFORMADO'
  const matricula = String(perfil?.matricula || '').trim() || '—'
  const email = String(perfil?.email || session?.user?.email || '').trim() || '—'
  const base = String(perfil?.base || perfil?.municipio_lotacao || '').trim() || '—'

  return {
    id: perfil?.id || session?.user?.id || '',
    nome: nome.toUpperCase(),
    cargo,
    matricula,
    email,
    base: base.toUpperCase(),
    instituicaoId: perfil?.instituicao_id || null,
  }
}

function normalizarArrayJson(val) {
  if (Array.isArray(val)) return val
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function parsearObjetoJsonSeguro(val) {
  if (!val) return null
  if (typeof val === 'object' && !Array.isArray(val)) return val
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
    } catch {
      return null
    }
  }
  return null
}

function formatarDataHoraPtBr(isoStr) {
  if (!isoStr) return '—'
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return String(isoStr)
  return d.toLocaleString('pt-BR')
}

function montarEnderecoLegivel(oc) {
  if (!oc) return '—'
  const natureza = String(oc.tipo_atendimento || 'PRIMÁRIO').toUpperCase()
  if (natureza !== 'PRIMÁRIO') {
    const orig = [
      oc.origem_instituicao,
      oc.origem_rua ? `${oc.origem_rua}${oc.origem_numero ? `, ${oc.origem_numero}` : ''}` : '',
      oc.origem_bairro,
      oc.origem_cidade || oc.origem_uf ? `${oc.origem_cidade || ''}/${oc.origem_uf || 'PR'}` : '',
    ]
      .filter(Boolean)
      .join(' • ')
    const dest = [
      oc.destino_instituicao,
      oc.destino_cidade || oc.destino_uf ? `${oc.destino_cidade || ''}/${oc.destino_uf || 'PR'}` : '',
    ]
      .filter(Boolean)
      .join(' • ')
    return `ORIGEM: ${orig || '—'} → DESTINO: ${dest || '—'}`
  }

  if (String(oc.tipo_via || '').toLowerCase() === 'rodovia') {
    const rod = [
      oc.rodovia_jurisdicao,
      oc.rodovia_codigo ? `${oc.rodovia_jurisdicao ? '-' : ''}${oc.rodovia_codigo}` : '',
      oc.rodovia_km ? `KM ${oc.rodovia_km}` : '',
      oc.ponto_referencia,
      oc.rodovia_cidade || oc.rodovia_uf
        ? `${oc.rodovia_cidade || ''}/${oc.rodovia_uf || 'PR'}`
        : '',
    ]
      .filter(Boolean)
      .join(' • ')
    return rod || '—'
  }

  const urb = [
    oc.via1 ? `${oc.via1}${oc.numero_end ? `, ${oc.numero_end}` : ''}` : '',
    oc.via2 ? `CRUZ. ${oc.via2}` : '',
    oc.bairro,
    oc.ponto_referencia ? `REF: ${oc.ponto_referencia}` : '',
    oc.cidade_urb || oc.estado ? `${oc.cidade_urb || ''}/${oc.estado || 'PR'}` : '',
  ]
    .filter(Boolean)
    .join(' • ')
  return urb || '—'
}

export async function salvarRasIndividualizada({
  ocorrenciaId,
  recurso,
  pacienteKey,
  dadosJson,
  pacienteLabel = null,
  viaturaId = null,
  instituicaoId = null,
  sincronizadoFinal = false,
} = {}) {
  if (!ocorrenciaId) {
    throw new Error('ocorrenciaId é obrigatório para salvar a RAS individualizada.')
  }

  const payloadString =
    typeof dadosJson === 'string'
      ? dadosJson
      : JSON.stringify(dadosJson ?? {})

  const { data, error } = await supabase.rpc('salvar_ras_individualizada', {
    p_ocorrencia_id: ocorrenciaId,
    p_recurso: String(recurso || 'RECURSO').trim().toUpperCase(),
    p_paciente_key: String(pacienteKey || 'PAC_1').trim().toUpperCase(),
    p_dados_json: payloadString,
    p_paciente_label: pacienteLabel ? String(pacienteLabel).trim() : null,
    p_viatura_id: viaturaId || null,
    p_instituicao_id: instituicaoId || null,
    p_sincronizado_final: Boolean(sincronizadoFinal),
  })

  if (error) {
    throw new Error(error.message || 'Erro ao salvar RAS individualizada no Supabase.')
  }

  return data
}

export function montarLinhaDoTempoOcorrencia({
  ocorrencia,
  empenhos = [],
  evolucoes = [],
  remanejamentos = [],
  logsAuditoria = [],
  auditLogs = [],
}) {
  const eventos = []

  if (ocorrencia?.criado_em) {
    eventos.push({
      timestamp: ocorrencia.criado_em,
      timestampFormatado: formatarDataHoraPtBr(ocorrencia.criado_em),
      categoria: 'ABERTURA TARM',
      origem: 'PAINEL_WEB',
      autor: ocorrencia.criado_por_nome || 'TARM',
      descricao: `Ocorrência #${ocorrencia.numero_ocorrencia || 'S/N'} registrada (${ocorrencia.tipo_atendimento || 'PRIMÁRIO'}) • Motivo: ${ocorrencia.motivo || '—'} • Prioridade: ${ocorrencia.prioridade || 'MEDIA'}`,
    })
  }

  if (ocorrencia?.protocolo_imv && ocorrencia?.imv_ativado_em) {
    eventos.push({
      timestamp: ocorrencia.imv_ativado_em,
      timestampFormatado: formatarDataHoraPtBr(ocorrencia.imv_ativado_em),
      categoria: 'PROTOCOLO IMV',
      origem: 'PAINEL_WEB',
      autor: ocorrencia.imv_ativado_por || 'REGULAÇÃO',
      descricao: 'Protocolo de Múltiplas Vítimas (IMV) ativado na ocorrência.',
    })
  }

  for (const emp of empenhos) {
    const baseTs = emp.criado_em || ocorrencia?.criado_em
    if (baseTs) {
      eventos.push({
        timestamp: baseTs,
        timestampFormatado: formatarDataHoraPtBr(baseTs),
        categoria: 'EMPENHO VTR',
        origem: 'PAINEL_WEB',
        autor: emp.empenhado_por_nome || 'RÁDIO OPERADOR',
        descricao: `Recurso ${emp.prefixo || 'VTR'} empenhado com status inicial ${emp.status_empenho || 'ACIONADA'}${emp.h_acionamento ? ` (Acionamento: ${emp.h_acionamento})` : ''}.`,
      })
    }

    if (emp.aceito_condutor && emp.aceito_em) {
      eventos.push({
        timestamp: emp.aceito_em,
        timestampFormatado: formatarDataHoraPtBr(emp.aceito_em),
        categoria: 'ACEITE CONDUTOR',
        origem: 'APP_CONDUTOR',
        autor: emp.aceito_por || emp.prefixo || 'CONDUTOR',
        descricao: `Acionamento aceito no app para ${emp.prefixo || 'VTR'}${emp.h_aceite ? ` às ${emp.h_aceite}` : ''}${emp.km_saida ? ` • KM Saída: ${emp.km_saida}` : ''}.`,
      })
    }

    const leituras = normalizarArrayJson(emp.lido_por)
    for (const l of leituras) {
      if (l?.lido_em) {
        eventos.push({
          timestamp: l.lido_em,
          timestampFormatado: formatarDataHoraPtBr(l.lido_em),
          categoria: 'LEITURA ACIONAMENTO',
          origem: 'APP_TRIPULACAO',
          autor: l.quem || emp.prefixo || 'EQUIPE',
          descricao: `Acionamento visualizado/confirmado por ${l.quem || 'TRIPULANTE'} na viatura ${emp.prefixo || ''}.`,
        })
      }
    }

    const marcos = [
      { campo: 'h_saida_base', rotulo: 'Saída da Base (QTI)' },
      { campo: 'h_chegada_qth', rotulo: 'Chegada ao QTH' },
      { campo: 'h_saida_qth', rotulo: 'Saída do QTH' },
      { campo: 'h_chegada_saude', rotulo: 'Chegada à Unidade de Saúde' },
      { campo: 'h_saida_saude', rotulo: 'Saída da Unidade de Saúde' },
      { campo: 'h_encerramento', rotulo: 'Encerramento do Empenho' },
    ]
    const tsMarcoBase = emp.atualizado_em || emp.criado_em || ocorrencia?.atualizado_em
    for (const m of marcos) {
      if (emp[m.campo] && tsMarcoBase) {
        eventos.push({
          timestamp: tsMarcoBase,
          timestampFormatado: formatarDataHoraPtBr(tsMarcoBase),
          categoria: 'MARCO HORÁRIO VTR',
          origem: 'VTR / CENTRAL',
          autor: emp.prefixo || 'EQUIPE',
          descricao: `${emp.prefixo || 'VTR'}: ${m.rotulo} registrado em ${emp[m.campo]} (Status: ${emp.status_empenho || '—'}${emp.em_qta_orfao ? ' • QTA ÓRFÃO' : ''}).`,
        })
      }
    }
  }

  for (const evo of evolucoes) {
    if (evo?.criado_em) {
      eventos.push({
        timestamp: evo.criado_em,
        timestampFormatado: formatarDataHoraPtBr(evo.criado_em),
        categoria: `EVOLUÇÃO (${evo.origem_aba || 'REGULADOR'})`,
        origem: 'PAINEL_WEB',
        autor: evo.autor_nome
          ? `${evo.autor_nome}${evo.autor_cargo ? ` (${evo.autor_cargo})` : ''}`
          : 'REGULAÇÃO',
        descricao:
          evo.evolucao_texto ||
          evo.quadro_clinico ||
          'Registro de evolução clínica na ocorrência.',
      })
    }
  }

  for (const rem of remanejamentos) {
    if (rem?.solicitado_em) {
      eventos.push({
        timestamp: rem.solicitado_em,
        timestampFormatado: formatarDataHoraPtBr(rem.solicitado_em),
        categoria: 'REMANEJAMENTO SOLICITADO',
        origem: 'PAINEL_WEB',
        autor: rem.solicitado_por_nome || 'CENTRAL',
        descricao: `Remanejamento da viatura ${rem.prefixo || ''} (Status: ${rem.status || '—'})${rem.motivo_central ? ` • Motivo: ${rem.motivo_central}` : ''}${rem.km_transicao ? ` • KM: ${rem.km_transicao}` : ''}.`,
      })
    }
    if (rem?.respondido_em) {
      eventos.push({
        timestamp: rem.respondido_em,
        timestampFormatado: formatarDataHoraPtBr(rem.respondido_em),
        categoria: `REMANEJAMENTO ${rem.status || 'RESPONDIDO'}`,
        origem: 'APP_CONDUTOR',
        autor: rem.prefixo || 'CONDUTOR',
        descricao: `Resposta do remanejamento (${rem.status || '—'})${rem.justificativa_recusa ? ` • Justificativa: ${rem.justificativa_recusa}` : ''}${rem.km_transicao ? ` • KM: ${rem.km_transicao}` : ''}.`,
      })
    }
  }

  for (const log of logsAuditoria) {
    if (log?.criado_em) {
      eventos.push({
        timestamp: log.criado_em,
        timestampFormatado: formatarDataHoraPtBr(log.criado_em),
        categoria: `LOG: ${log.acao || 'ALTERAÇÃO'}`,
        origem: log.origem || 'SISTEMA',
        autor: log.usuario_nome
          ? `${log.usuario_nome}${log.usuario_cargo ? ` (${log.usuario_cargo})` : ''}`
          : 'SISTEMA',
        descricao: `[${log.tabela_afetada || '—'}] ${log.campo_alterado || ''}: "${log.valor_anterior ?? '—'}" → "${log.valor_novo ?? '—'}"`,
      })
    }
  }

  for (const alog of auditLogs) {
    if (alog?.criado_em) {
      eventos.push({
        timestamp: alog.criado_em,
        timestampFormatado: formatarDataHoraPtBr(alog.criado_em),
        categoria: `AUDIT: ${alog.acao || 'EVENTO'}`,
        origem: 'AUDIT_LOGS',
        autor: alog.usuario_id || 'SISTEMA',
        descricao: `[${alog.tabela_afetada || '—'}] ${alog.detalhes ? JSON.stringify(alog.detalhes) : ''}`,
      })
    }
  }

  return eventos.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
}

export async function carregarDadosAuditoriaSomenteLeitura({
  limiteOcorrencias = 300,
  instituicaoId = null,
  cargo = '',
} = {}) {
  const cargoUpper = String(cargo || '').trim().toUpperCase()
  const instIdLimpo = instituicaoId ? String(instituicaoId).trim() : null
  const isGestorGlobal = !instIdLimpo && cargoUpper === 'GESTOR'

  if (!instIdLimpo && !isGestorGlobal) {
    return {
      ocorrencias: [],
      viaturas: [],
      instituicoes: [],
      logsAuditoria: [],
      auditLogs: [],
      rasAtendimentos: [],
    }
  }

  let queryOc = supabase
    .from('ocorrencias')
    .select('*')
    .order('criado_em', { ascending: false })
    .limit(limiteOcorrencias)

  let queryVtr = supabase
    .from('viaturas')
    .select('id, prefixo, tipo, base_cidade, base_uf, status, instituicao_id, possui_app, app_logado, ultimo_ping_em')
    .order('prefixo', { ascending: true })

  let queryInst = supabase
    .from('instituicoes')
    .select('id, nome, sigla, uf, municipio, ativa')

  if (instIdLimpo) {
    queryOc = queryOc.eq('instituicao_id', instIdLimpo)
    queryVtr = queryVtr.eq('instituicao_id', instIdLimpo)
    queryInst = queryInst.eq('id', instIdLimpo)
  }

  const [ocRes, vtrRes, instRes] = await Promise.all([queryOc, queryVtr, queryInst])

  const erroBase = ocRes.error || vtrRes.error || instRes.error
  if (erroBase) {
    throw new Error(erroBase.message || 'Erro ao consultar dados base de auditoria.')
  }

  const ocorrencias = ocRes.data || []
  const viaturas = vtrRes.data || []
  const instituicoes = instRes.data || []
  const idsOcorrencias = ocorrencias.map((o) => o.id).filter(Boolean)
  const idsOcorrenciasStr = idsOcorrencias.map((id) => String(id))

  let empenhos = []
  let evolucoes = []
  let remanejamentos = []
  let logsAuditoria = []
  let auditLogs = []
  let rasAtendimentos = []

  if (instIdLimpo) {
    if (idsOcorrencias.length > 0) {
      const filtroRem = idsOcorrencias
        .map((id) => `ocorrencia_origem_id.eq.${id},ocorrencia_destino_id.eq.${id}`)
        .join(',')

      const [empRes, evoRes, remRes, logsRes, auditRes, rasRes] = await Promise.all([
        supabase
          .from('ocorrencia_viaturas')
          .select('*')
          .in('ocorrencia_id', idsOcorrencias)
          .order('criado_em', { ascending: false })
          .limit(1000),
        supabase
          .from('ocorrencia_evolucoes')
          .select('*')
          .in('ocorrencia_id', idsOcorrencias)
          .order('criado_em', { ascending: true })
          .limit(1500),
        supabase
          .from('viatura_remanejamentos')
          .select('*')
          .or(filtroRem)
          .order('solicitado_em', { ascending: false })
          .limit(500),
        supabase
          .from('logs_auditoria')
          .select('*')
          .in('registro_id', idsOcorrenciasStr)
          .order('criado_em', { ascending: false })
          .limit(1500),
        supabase
          .from('audit_logs')
          .select('*')
          .in('registro_id', idsOcorrenciasStr)
          .order('criado_em', { ascending: false })
          .limit(1000),
        supabase
          .from('ras_atendimentos')
          .select('*')
          .in('ocorrencia_id', idsOcorrencias)
          .order('atualizado_em', { ascending: false })
          .limit(1500),
      ])

      const erroDetalhes =
        empRes.error ||
        evoRes.error ||
        remRes.error ||
        logsRes.error ||
        auditRes.error ||
        rasRes.error

      if (erroDetalhes) {
        throw new Error(erroDetalhes.message || 'Erro ao consultar detalhes de auditoria.')
      }

      empenhos = empRes.data || []
      evolucoes = evoRes.data || []
      remanejamentos = remRes.data || []
      logsAuditoria = logsRes.data || []
      auditLogs = auditRes.data || []
      rasAtendimentos = rasRes.data || []
    }
  } else {
    const [empRes, evoRes, remRes, logsRes, auditRes, rasRes] = await Promise.all([
      supabase
        .from('ocorrencia_viaturas')
        .select('*')
        .order('criado_em', { ascending: false })
        .limit(1000),
      supabase
        .from('ocorrencia_evolucoes')
        .select('*')
        .order('criado_em', { ascending: true })
        .limit(1500),
      supabase
        .from('viatura_remanejamentos')
        .select('*')
        .order('solicitado_em', { ascending: false })
        .limit(500),
      supabase
        .from('logs_auditoria')
        .select('*')
        .order('criado_em', { ascending: false })
        .limit(1500),
      supabase
        .from('audit_logs')
        .select('*')
        .order('criado_em', { ascending: false })
        .limit(1000),
      supabase
        .from('ras_atendimentos')
        .select('*')
        .order('atualizado_em', { ascending: false })
        .limit(1500),
    ])

    const erroDetalhes =
      empRes.error ||
      evoRes.error ||
      remRes.error ||
      logsRes.error ||
      auditRes.error ||
      rasRes.error

    if (erroDetalhes) {
      throw new Error(erroDetalhes.message || 'Erro ao consultar dados de auditoria.')
    }

    empenhos = empRes.data || []
    evolucoes = evoRes.data || []
    remanejamentos = remRes.data || []
    logsAuditoria = logsRes.data || []
    auditLogs = auditRes.data || []
    rasAtendimentos = rasRes.data || []
  }

  const mapaInstituicoes = new Map(instituicoes.map((i) => [i.id, i]))
  const mapaViaturas = new Map(viaturas.map((v) => [v.id, v]))

  const empenhosPorOc = new Map()
  for (const emp of empenhos) {
    if (!emp?.ocorrencia_id) continue
    const arr = empenhosPorOc.get(emp.ocorrencia_id) || []
    arr.push(emp)
    empenhosPorOc.set(emp.ocorrencia_id, arr)
  }

  const evolucoesPorOc = new Map()
  for (const evo of evolucoes) {
    if (!evo?.ocorrencia_id) continue
    const arr = evolucoesPorOc.get(evo.ocorrencia_id) || []
    arr.push(evo)
    evolucoesPorOc.set(evo.ocorrencia_id, arr)
  }

  const remanejamentosPorOc = new Map()
  for (const rem of remanejamentos) {
    for (const ocId of [rem?.ocorrencia_origem_id, rem?.ocorrencia_destino_id]) {
      if (!ocId) continue
      const arr = remanejamentosPorOc.get(ocId) || []
      arr.push(rem)
      remanejamentosPorOc.set(ocId, arr)
    }
  }

  const logsPorOc = new Map()
  for (const log of logsAuditoria) {
    if (!log?.registro_id) continue
    const arr = logsPorOc.get(String(log.registro_id)) || []
    arr.push(log)
    logsPorOc.set(String(log.registro_id), arr)
  }

  const auditPorOc = new Map()
  for (const alog of auditLogs) {
    if (!alog?.registro_id) continue
    const arr = auditPorOc.get(String(alog.registro_id)) || []
    arr.push(alog)
    auditPorOc.set(String(alog.registro_id), arr)
  }

  const rasPorOc = new Map()
  for (const ras of rasAtendimentos) {
    if (!ras?.ocorrencia_id) continue
    const arr = rasPorOc.get(String(ras.ocorrencia_id)) || []
    const dadosObj = parsearObjetoJsonSeguro(ras.dados_json)
    arr.push({
      id: ras.id,
      recurso: String(ras.recurso || 'RECURSO').trim().toUpperCase(),
      pacienteKey: String(ras.paciente_key || 'PAC_1').trim().toUpperCase(),
      paciente:
        ras.paciente_label ||
        dadosObj?.identificacao?.campos?.nome ||
        ras.paciente_key ||
        'PACIENTE',
      sincronizado_final: Boolean(ras.sincronizado_final),
      atualizado_em: ras.atualizado_em,
      dados_json: ras.dados_json,
      dados: dadosObj,
    })
    rasPorOc.set(String(ras.ocorrencia_id), arr)
  }

  const ocorrenciasConsolidadas = ocorrencias.map((oc) => {
    const inst = mapaInstituicoes.get(oc.instituicao_id)
    const vtrPrincipal = mapaViaturas.get(oc.viatura_id)
    const emps = empenhosPorOc.get(oc.id) || []
    const evos = evolucoesPorOc.get(oc.id) || []
    const rems = remanejamentosPorOc.get(oc.id) || []
    const lAud = logsPorOc.get(String(oc.id)) || []
    const aAud = auditPorOc.get(String(oc.id)) || []
    const rasRegistros = rasPorOc.get(String(oc.id)) || []

    const municipio =
      oc.cidade_urb ||
      oc.rodovia_cidade ||
      oc.origem_cidade ||
      vtrPrincipal?.base_cidade ||
      inst?.municipio ||
      '—'

    const prefixos = Array.from(
      new Set(
        [
          ...emps.map((e) => e.prefixo),
          vtrPrincipal?.prefixo,
          ...rems.map((r) => r.prefixo),
          ...rasRegistros.map((r) => r.recurso),
        ]
          .map((p) => String(p || '').trim().toUpperCase())
          .filter(Boolean)
      )
    )

    const origensEventos = Array.from(
      new Set(
        [
          ...lAud.map((l) => l.origem),
          ...emps.map((e) => (e.aceito_condutor ? 'APP_CONDUTOR' : 'PAINEL_WEB')),
          ...rems.map((r) => r.status),
        ]
          .map((o) => String(o || '').trim().toUpperCase())
          .filter(Boolean)
      )
    )

    const linhaDoTempo = montarLinhaDoTempoOcorrencia({
      ocorrencia: oc,
      empenhos: emps,
      evolucoes: evos,
      remanejamentos: rems,
      logsAuditoria: lAud,
      auditLogs: aAud,
    })

    return {
      ...oc,
      instituicaoSigla: inst?.sigla || inst?.nome || '—',
      municipioConsolidado: String(municipio).toUpperCase(),
      enderecoConsolidado: montarEnderecoLegivel(oc),
      prefixosConsolidados: prefixos,
      origensEventos,
      empenhos: emps,
      evolucoes: evos,
      remanejamentos: rems,
      logsAuditoria: lAud,
      auditLogs: aAud,
      ras_registros: rasRegistros,
      linhaDoTempo,
      criadoEmFormatado: formatarDataHoraPtBr(oc.criado_em),
      atualizadoEmFormatado: formatarDataHoraPtBr(oc.atualizado_em),
    }
  })

  return {
    ocorrencias: ocorrenciasConsolidadas,
    viaturas,
    instituicoes,
    logsAuditoria,
    auditLogs,
    rasAtendimentos,
  }
}
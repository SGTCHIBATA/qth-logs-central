import { supabase } from './supabase'

function normalizarIdentidadePerfil(perfil) {
  const usuarioId = perfil?.id || perfil?.usuario_id || null
  const usuarioNome =
    String(perfil?.nome_completo || perfil?.usuario_nome || perfil?.email || 'SISTEMA')
      .trim()
      .toUpperCase() || 'SISTEMA'
  const usuarioCargo =
    String(perfil?.cargo || perfil?.usuario_cargo || 'OPERACIONAL')
      .trim()
      .toUpperCase() || 'OPERACIONAL'

  return {
    usuarioId,
    usuarioNome,
    usuarioCargo,
  }
}

function ordenarEstruturaJson(valor) {
  if (Array.isArray(valor)) {
    return valor.map(ordenarEstruturaJson)
  }
  if (valor && typeof valor === 'object') {
    const ordenado = {}
    for (const chave of Object.keys(valor).sort()) {
      ordenado[chave] = ordenarEstruturaJson(valor[chave])
    }
    return ordenado
  }
  return valor
}

export function serializarValorAuditoria(valor) {
  if (valor === undefined || valor === null) return null
  if (typeof valor === 'boolean') return valor ? 'true' : 'false'
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor) : null
  if (Array.isArray(valor)) {
    const itensLimpos = valor
      .map((item) =>
        item && typeof item === 'object'
          ? JSON.stringify(ordenarEstruturaJson(item))
          : String(item ?? '').trim()
      )
      .filter((item) => item.length > 0)
    return itensLimpos.join(', ')
  }
  if (typeof valor === 'object') {
    try {
      return JSON.stringify(ordenarEstruturaJson(valor))
    } catch {
      return String(valor)
    }
  }
  return String(valor)
}

function normalizarParaComparacao(valor) {
  if (valor === undefined || valor === null) return ''
  if (Array.isArray(valor)) {
    return valor
      .map((item) =>
        item && typeof item === 'object'
          ? JSON.stringify(ordenarEstruturaJson(item))
          : String(item ?? '').trim().toUpperCase()
      )
      .filter(Boolean)
      .sort()
      .join('|')
  }
  if (typeof valor === 'object') {
    try {
      return JSON.stringify(ordenarEstruturaJson(valor))
    } catch {
      return String(valor).trim()
    }
  }
  return String(valor).trim()
}

export async function registrarAuditoria({
  perfil,
  tabela,
  registroId = null,
  acao,
  campo = 'REGISTRO',
  valorAnterior = null,
  valorNovo = null,
  origem = 'PAINEL_WEB',
}) {
  try {
    const { usuarioId, usuarioNome, usuarioCargo } = normalizarIdentidadePerfil(perfil)

    const linha = {
      usuario_id: usuarioId,
      usuario_nome: usuarioNome,
      usuario_cargo: usuarioCargo,
      tabela_afetada: String(tabela || 'DESCONHECIDA').trim().toLowerCase(),
      registro_id: registroId !== undefined && registroId !== null ? String(registroId) : null,
      acao: String(acao || 'EVENTO').trim().toUpperCase(),
      campo_alterado: String(campo || 'REGISTRO').trim(),
      valor_anterior: serializarValorAuditoria(valorAnterior),
      valor_novo: serializarValorAuditoria(valorNovo),
      origem: String(origem || 'PAINEL_WEB').trim().toUpperCase(),
    }

    const { error } = await supabase.from('logs_auditoria').insert(linha)
    if (error) {
      console.error('[AUDITORIA] Falha ao gravar em logs_auditoria:', error.message, linha)
      return { ok: false, error }
    }
    return { ok: true, error: null }
  } catch (error) {
    console.error('[AUDITORIA] Exceção inesperada ao registrar auditoria:', error)
    return { ok: false, error }
  }
}

export async function registrarAlteracoesEmLote({
  perfil,
  tabela,
  registroId = null,
  anterior = {},
  novo = {},
  campos = [],
  acao = 'EDICAO',
  origem = 'PAINEL_WEB',
}) {
  const listaCampos =
    Array.isArray(campos) && campos.length > 0
      ? campos
      : Array.from(new Set([...Object.keys(anterior || {}), ...Object.keys(novo || {})]))

  const resultados = []
  let houveFalha = false

  for (const campo of listaCampos) {
    if (campo === 'atualizado_em' || campo === 'updated_at') continue

    const valAntBruto = anterior?.[campo]
    const valNovBruto = novo?.[campo]

    if (normalizarParaComparacao(valAntBruto) !== normalizarParaComparacao(valNovBruto)) {
      const res = await registrarAuditoria({
        perfil,
        tabela,
        registroId,
        acao,
        campo,
        valorAnterior: valAntBruto,
        valorNovo: valNovBruto,
        origem,
      })
      resultados.push(res)
      if (!res.ok) {
        houveFalha = true
      }
    }
  }

  return {
    ok: !houveFalha,
    totalGravados: resultados.filter((r) => r.ok).length,
    falhas: resultados.filter((r) => !r.ok),
  }
}
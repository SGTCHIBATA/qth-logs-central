import { supabase } from '../lib/supabase'
import { registrarAuditoria } from '../lib/auditoria'
import {
  UFS_BRASIL,
  STATUS_VIATURA_VALIDOS,
  ROUTING_MODES_VALIDOS,
  CARGOS_PERFIL_VALIDOS,
} from './importacaoXlsxMassa'

export const TIPOS_VIATURA_BANCO = [
  'USA',
  'USB',
  'VIR',
  'MOTOLANCIA',
  'AEROMEDICO',
]

export const STATUS_VIATURA_BANCO = [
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

export const CARGOS_PERFIL_BANCO = [
  'GESTOR',
  'COORDENADOR',
  'RADIO OPERADOR',
  'MEDICO REGULADOR',
  'TARM',
  'TRIPULANTE',
]

export const FUNCOES_VTR_BANCO = [
  'MEDICO',
  'ENFERMEIRO',
  'CONDUTOR',
  'TECNICO',
  'ESTAGIO OP.',
  'ALUNO',
  'COORDENACAO',
]

function normalizarTexto(val) {
  return String(val ?? '').trim()
}

function normalizarMaiuscula(val) {
  return String(val ?? '').trim().toUpperCase()
}

function parseBoolTriagem(val, padrao = true) {
  if (typeof val === 'boolean') return { ok: true, valor: val }
  const s = String(val ?? '').trim().toUpperCase()
  if (!s) return { ok: true, valor: padrao }
  if (['SIM', 'S', 'TRUE', '1', 'ATIVO', 'ATIVA'].includes(s)) return { ok: true, valor: true }
  if (['NAO', 'NÃO', 'N', 'FALSE', '0', 'INATIVO', 'INATIVA'].includes(s)) return { ok: true, valor: false }
  return { ok: false, valor: padrao }
}

function parseBoolObrigatorioTriagem(val) {
  if (typeof val === 'boolean') return { ok: true, valor: val }
  const s = String(val ?? '').trim().toUpperCase()
  if (!s) return { ok: false, valor: false }
  if (['SIM', 'S', 'TRUE', '1', 'ATIVO', 'ATIVA'].includes(s)) return { ok: true, valor: true }
  if (['NAO', 'NÃO', 'N', 'FALSE', '0', 'INATIVO', 'INATIVA'].includes(s)) return { ok: true, valor: false }
  return { ok: false, valor: false }
}

function normalizarMatriculaMin5(raw) {
  const limpa = String(raw ?? '').trim().toUpperCase()
  if (!limpa) return ''
  return limpa.padStart(5, '0')
}

function parseListaMunicipios(val) {
  if (Array.isArray(val)) {
    return Array.from(
      new Set(val.map((m) => normalizarMaiuscula(m)).filter(Boolean))
    )
  }
  return Array.from(
    new Set(
      String(val ?? '')
        .split(/[,;|\n]+/)
        .map((m) => normalizarMaiuscula(m))
        .filter(Boolean)
    )
  )
}

export const CONFIG_TRIAGEM_ESCOPOS = {
  frota: {
    escopo: 'frota',
    titulo: 'Triagem de Importação — Frota (Viaturas)',
    tabela: 'viaturas',
    exigeInstituicaoId: false,
    campos: [
      { chave: 'prefixo', rotulo: 'Prefixo', tipo: 'texto', obrigatorio: true },
      { chave: 'placa', rotulo: 'Placa', tipo: 'texto', obrigatorio: false },
      { chave: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: TIPOS_VIATURA_BANCO, obrigatorio: true },
      { chave: 'status', rotulo: 'Status', tipo: 'select', opcoes: STATUS_VIATURA_BANCO, obrigatorio: true },
      { chave: 'estado', rotulo: 'UF', tipo: 'select', opcoes: UFS_BRASIL, obrigatorio: true },
      { chave: 'cidade', rotulo: 'Cidade / Base', tipo: 'texto', obrigatorio: true },
      { chave: 'km_atual', rotulo: 'KM Atual', tipo: 'numero', obrigatorio: false },
      { chave: 'possui_app', rotulo: 'Possui App', tipo: 'booleano', obrigatorio: false },
      { chave: 'compartilhado_pool', rotulo: 'Compartilhado Pool', tipo: 'booleano', obrigatorio: true },
      { chave: 'recurso_externo', rotulo: 'Recurso Externo', tipo: 'booleano', obrigatorio: true },
      { chave: 'ativo', rotulo: 'Ativo', tipo: 'booleano', obrigatorio: false },
    ],
  },
  bases: {
    escopo: 'bases',
    titulo: 'Triagem de Importação — Bases Operacionais',
    tabela: 'bases_operacionais',
    exigeInstituicaoId: true,
    campos: [
      { chave: 'instituicao_id', rotulo: 'Instituição (ID)', tipo: 'texto', obrigatorio: true },
      { chave: 'regional_saude_id', rotulo: 'Regional de Saúde (ID)', tipo: 'texto', obrigatorio: false },
      { chave: 'nome', rotulo: 'Nome da Base', tipo: 'texto', obrigatorio: true },
      { chave: 'uf', rotulo: 'UF', tipo: 'select', opcoes: UFS_BRASIL, obrigatorio: true },
      { chave: 'cidade', rotulo: 'Cidade', tipo: 'texto', obrigatorio: true },
      { chave: 'central_regulacao', rotulo: 'Central de Regulação', tipo: 'texto', obrigatorio: false },
      { chave: 'sede', rotulo: 'Sede', tipo: 'texto', obrigatorio: true },
      { chave: 'cep', rotulo: 'CEP', tipo: 'texto', obrigatorio: false },
      { chave: 'logradouro', rotulo: 'Logradouro', tipo: 'texto', obrigatorio: true },
      { chave: 'numero', rotulo: 'Número', tipo: 'texto', obrigatorio: true },
      { chave: 'bairro', rotulo: 'Bairro', tipo: 'texto', obrigatorio: false },
      { chave: 'latitude', rotulo: 'Latitude', tipo: 'numero', obrigatorio: false },
      { chave: 'longitude', rotulo: 'Longitude', tipo: 'numero', obrigatorio: false },
      { chave: 'ativa', rotulo: 'Ativa', tipo: 'booleano', obrigatorio: false },
    ],
  },
  gestor: {
    escopo: 'gestor',
    titulo: 'Triagem de Importação — Equipe / Perfis',
    tabela: 'perfis',
    exigeInstituicaoId: false,
    campos: [
      { chave: 'nome_completo', rotulo: 'Nome Completo', tipo: 'texto', obrigatorio: true },
      { chave: 'cargo', rotulo: 'Cargo', tipo: 'select', opcoes: CARGOS_PERFIL_BANCO, obrigatorio: true },
      { chave: 'funcao_vtr', rotulo: 'Função na VTR', tipo: 'select', opcoes: ['', ...FUNCOES_VTR_BANCO], obrigatorio: false },
      { chave: 'crm_numero', rotulo: 'CRM Número', tipo: 'texto', obrigatorio: false },
      { chave: 'crm_uf', rotulo: 'CRM UF', tipo: 'select', opcoes: ['', ...UFS_BRASIL], obrigatorio: false },
      { chave: 'coren_numero', rotulo: 'COREN Número', tipo: 'texto', obrigatorio: false },
      { chave: 'coren_uf', rotulo: 'COREN UF', tipo: 'select', opcoes: ['', ...UFS_BRASIL], obrigatorio: false },
      { chave: 'matricula', rotulo: 'Matrícula', tipo: 'texto', obrigatorio: true },
      { chave: 'cpf', rotulo: 'CPF', tipo: 'texto', obrigatorio: false },
      { chave: 'email', rotulo: 'E-mail', tipo: 'texto', obrigatorio: false },
      { chave: 'base', rotulo: 'Base', tipo: 'texto', obrigatorio: false },
      { chave: 'municipio_lotacao', rotulo: 'Município de Lotação', tipo: 'texto', obrigatorio: false },
      { chave: 'ativo', rotulo: 'Ativo', tipo: 'booleano', obrigatorio: false },
    ],
  },
  regionais: {
    escopo: 'regionais',
    titulo: 'Triagem de Importação — Regionais de Saúde',
    tabela: 'regionais_saude',
    exigeInstituicaoId: false,
    campos: [
      { chave: 'uf', rotulo: 'UF', tipo: 'select', opcoes: UFS_BRASIL, obrigatorio: true },
      { chave: 'codigo', rotulo: 'Código', tipo: 'texto', obrigatorio: false },
      { chave: 'nome', rotulo: 'Nome da Regional', tipo: 'texto', obrigatorio: true },
      { chave: 'municipio_sede', rotulo: 'Município Sede', tipo: 'texto', obrigatorio: false },
      { chave: 'municipios', rotulo: 'Municípios (separados por vírgula)', tipo: 'lista_municipios', obrigatorio: false },
      { chave: 'ativa', rotulo: 'Ativa', tipo: 'booleano', obrigatorio: false },
    ],
  },
  instituicoes: {
    escopo: 'instituicoes',
    titulo: 'Triagem de Importação — Instituições',
    tabela: 'instituicoes',
    exigeInstituicaoId: false,
    campos: [
      { chave: 'nome', rotulo: 'Nome da Instituição', tipo: 'texto', obrigatorio: true },
      { chave: 'sigla', rotulo: 'Sigla', tipo: 'texto', obrigatorio: true },
      { chave: 'uf', rotulo: 'UF', tipo: 'select', opcoes: ['', ...UFS_BRASIL], obrigatorio: true },
      { chave: 'municipio', rotulo: 'Município', tipo: 'texto', obrigatorio: false },
      { chave: 'ativa', rotulo: 'Ativa', tipo: 'booleano', obrigatorio: false },
      { chave: 'limite_viaturas', rotulo: 'Limite de Viaturas', tipo: 'numero', obrigatorio: false },
      { chave: 'limite_usuarios', rotulo: 'Limite de Usuários', tipo: 'numero', obrigatorio: false },
      { chave: 'routing_enabled', rotulo: 'Roteamento Habilitado', tipo: 'booleano', obrigatorio: false },
      { chave: 'routing_mode', rotulo: 'Modo de Roteamento', tipo: 'select', opcoes: ROUTING_MODES_VALIDOS, obrigatorio: false },
      { chave: 'routing_url', rotulo: 'URL de Roteamento', tipo: 'texto', obrigatorio: false },
      { chave: 'routing_timeout_ms', rotulo: 'Timeout Roteamento (ms)', tipo: 'numero', obrigatorio: false },
      { chave: 'observacoes_plataforma', rotulo: 'Observações da Plataforma', tipo: 'texto', obrigatorio: false },
    ],
  },
}

export function obterConfigTriagemEscopo(escopo) {
  const chave = normalizarTexto(escopo).toLowerCase()
  const cfg = CONFIG_TRIAGEM_ESCOPOS[chave]
  if (!cfg) {
    throw new Error(`Escopo de triagem não suportado: "${chave}".`)
  }
  return cfg
}

function adicionarPendencia(lista, porCampo, campo, mensagem) {
  lista.push({ campo, mensagem })
  if (!porCampo[campo]) porCampo[campo] = []
  porCampo[campo].push(mensagem)
}

export function revalidarItemTriagem({
  escopo,
  dados = {},
  instituicaoIdContexto = null,
}) {
  const cfg = obterConfigTriagemEscopo(escopo)
  const pendencias = []
  const pendenciasPorCampo = {}
  const d = { ...dados }

  if (cfg.escopo === 'frota') {
    const prefixo = normalizarMaiuscula(d.prefixo)
    const tipo = normalizarMaiuscula(d.tipo)
    const status = normalizarMaiuscula(d.status || 'DISPONIVEL')
    const estado = normalizarMaiuscula(d.estado || d.base_uf)
    const cidade = normalizarMaiuscula(d.cidade || d.base_cidade)
    const kmRaw = String(d.km_atual ?? '').trim()

    if (!prefixo || prefixo.length < 2) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'prefixo', 'Prefixo obrigatório (mínimo 2 caracteres).')
    }
    if (!TIPOS_VIATURA_BANCO.includes(tipo)) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'tipo',
        `Tipo inválido para o banco (${tipo || 'vazio'}). Permitidos: ${TIPOS_VIATURA_BANCO.join(', ')}.`
      )
    }
    const todosStatusPermitidos = Array.from(new Set([...STATUS_VIATURA_BANCO, ...STATUS_VIATURA_VALIDOS]))
    if (!todosStatusPermitidos.includes(status)) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'status',
        `Status inválido (${status || 'vazio'}).`
      )
    }
    if (!UFS_BRASIL.includes(estado)) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'estado', 'UF obrigatória com 2 letras válidas.')
    }
    if (!cidade) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'cidade', 'Cidade/base obrigatória.')
    }
    if (kmRaw !== '') {
      const n = Number(kmRaw.replace(',', '.'))
      if (Number.isNaN(n) || n < 0) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'km_atual', 'KM atual deve ser número >= 0.')
      }
    }

    const bApp = parseBoolTriagem(d.possui_app, true)
    const bPool = parseBoolObrigatorioTriagem(d.compartilhado_pool)
    const bExt = parseBoolObrigatorioTriagem(d.recurso_externo)
    const bAtivo = parseBoolTriagem(d.ativo, true)

    if (!bApp.ok) adicionarPendencia(pendencias, pendenciasPorCampo, 'possui_app', 'Informe SIM ou NÃO.')
    if (!bPool.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'compartilhado_pool', 'compartilhado_pool é obrigatório (SIM ou NÃO).')
    }
    if (!bExt.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'recurso_externo', 'recurso_externo é obrigatório (SIM ou NÃO).')
    }
    if (!bAtivo.ok) adicionarPendencia(pendencias, pendenciasPorCampo, 'ativo', 'Informe SIM ou NÃO.')
    if (bExt.ok && bPool.ok && bExt.valor && bPool.valor) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'recurso_externo',
        'recurso_externo=SIM não pode ser combinado com compartilhado_pool=SIM.'
      )
    }
  } else if (cfg.escopo === 'bases') {
    const instId = normalizarTexto(d.instituicao_id || instituicaoIdContexto)
    const nome = normalizarMaiuscula(d.nome)
    const uf = normalizarMaiuscula(d.uf)
    const cidade = normalizarMaiuscula(d.cidade)
    const sede = normalizarMaiuscula(d.sede)
    const logradouro = normalizarMaiuscula(d.logradouro)
    const numero = normalizarMaiuscula(d.numero)
    const latRaw = String(d.latitude ?? '').trim()
    const lngRaw = String(d.longitude ?? '').trim()
    const bAtiva = parseBoolTriagem(d.ativa, true)

    if (!instId) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'instituicao_id', 'Instituição (instituicao_id) obrigatória para base operacional.')
    }
    if (!nome) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'nome', 'Nome da base é obrigatório.')
    }
    if (!UFS_BRASIL.includes(uf)) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'uf', 'UF obrigatória com 2 letras válidas.')
    }
    if (!cidade) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'cidade', 'Cidade é obrigatória.')
    }
    if (!sede) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'sede', 'Sede é obrigatória.')
    }
    if (!logradouro) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'logradouro', 'Logradouro é obrigatório.')
    }
    if (!numero) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'numero', 'Número é obrigatório.')
    }
    if (!bAtiva.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'ativa', 'Informe SIM ou NÃO.')
    }
    if (latRaw !== '') {
      const latNum = Number(latRaw.replace(',', '.'))
      if (Number.isNaN(latNum) || latNum < -90 || latNum > 90) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'latitude', 'Latitude deve estar entre -90 e 90.')
      }
    }
    if (lngRaw !== '') {
      const lngNum = Number(lngRaw.replace(',', '.'))
      if (Number.isNaN(lngNum) || lngNum < -180 || lngNum > 180) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'longitude', 'Longitude deve estar entre -180 e 180.')
      }
    }
  } else if (cfg.escopo === 'gestor') {
    const nomeCompleto = normalizarMaiuscula(d.nome_completo)
    const cargo = normalizarMaiuscula(d.cargo)
    const funcaoVtr = normalizarMaiuscula(d.funcao_vtr)
    const crmNumero = normalizarMaiuscula(d.crm_numero)
    const crmUf = normalizarMaiuscula(d.crm_uf)
    const corenNumero = normalizarMaiuscula(d.coren_numero)
    const corenUf = normalizarMaiuscula(d.coren_uf)
    const matricula = normalizarMatriculaMin5(d.matricula)
    const bAtivo = parseBoolTriagem(d.ativo, true)

    const todosCargos = Array.from(new Set([...CARGOS_PERFIL_BANCO, ...CARGOS_PERFIL_VALIDOS]))
    if (!nomeCompleto) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'nome_completo', 'Nome completo é obrigatório.')
    }
    if (!cargo || !todosCargos.includes(cargo)) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'cargo',
        `Cargo obrigatório e válido (${CARGOS_PERFIL_BANCO.join(', ')}).`
      )
    }
    if (funcaoVtr && !FUNCOES_VTR_BANCO.includes(funcaoVtr)) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'funcao_vtr',
        `Função na VTR inválida (${funcaoVtr}). Permitidos: ${FUNCOES_VTR_BANCO.join(', ')}.`
      )
    }
    if (!matricula) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'matricula', 'Matrícula é obrigatória.')
    }
    if (!bAtivo.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'ativo', 'Informe SIM ou NÃO.')
    }

    const exigeCrm = cargo === 'MEDICO REGULADOR' || funcaoVtr === 'MEDICO'
    const exigeCoren = funcaoVtr === 'ENFERMEIRO' || funcaoVtr === 'TECNICO'
    const pedeCorenOpcional = !exigeCoren && cargo === 'TARM'

    if (exigeCrm) {
      if (!crmNumero) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'crm_numero', 'CRM obrigatório para MEDICO REGULADOR ou função MEDICO.')
      }
      if (!crmUf) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'crm_uf', 'UF do CRM obrigatória para MEDICO REGULADOR ou função MEDICO.')
      }
    }
    if (crmUf && !UFS_BRASIL.includes(crmUf)) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'crm_uf', `UF do CRM inválida (${crmUf}).`)
    }

    if (exigeCoren) {
      if (!corenNumero) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'coren_numero', 'COREN obrigatório para função ENFERMEIRO ou TECNICO.')
      }
      if (!corenUf) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'coren_uf', 'UF do COREN obrigatória para função ENFERMEIRO ou TECNICO.')
      }
    }
    if ((exigeCoren || pedeCorenOpcional) && corenUf && !UFS_BRASIL.includes(corenUf)) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'coren_uf', `UF do COREN inválida (${corenUf}).`)
    }
  } else if (cfg.escopo === 'regionais') {
    const uf = normalizarMaiuscula(d.uf)
    const nome = normalizarMaiuscula(d.nome)
    const municipioSede = normalizarMaiuscula(d.municipio_sede)
    const municipios = parseListaMunicipios(d.municipios)
    const bAtiva = parseBoolTriagem(d.ativa, true)

    if (!UFS_BRASIL.includes(uf)) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'uf', 'UF obrigatória com 2 letras válidas.')
    }
    if (!nome) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'nome', 'Nome da regional é obrigatório.')
    }
    if (!bAtiva.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'ativa', 'Informe SIM ou NÃO.')
    }
    if (municipioSede && !municipios.includes(municipioSede)) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'municipio_sede',
        'Município sede deve constar na lista de municípios da regional.'
      )
    }
  } else if (cfg.escopo === 'instituicoes') {
    const nome = normalizarMaiuscula(d.nome)
    const sigla = normalizarMaiuscula(d.sigla)
    const uf = normalizarMaiuscula(d.uf)
    const bAtiva = parseBoolTriagem(d.ativa, true)
    const bRouting = parseBoolTriagem(d.routing_enabled, false)
    const routingMode = normalizarMaiuscula(d.routing_mode || 'OSRM_DEFAULT')

    if (!nome) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'nome', 'Nome da instituição é obrigatório.')
    }
    if (!sigla) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'sigla', 'Sigla é obrigatória.')
    }
    if (!UFS_BRASIL.includes(uf)) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'uf', 'UF obrigatória com 2 letras válidas.')
    }
    if (!bAtiva.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'ativa', 'Informe SIM ou NÃO.')
    }
    if (!bRouting.ok) {
      adicionarPendencia(pendencias, pendenciasPorCampo, 'routing_enabled', 'Informe SIM ou NÃO.')
    }
    if (!ROUTING_MODES_VALIDOS.includes(routingMode)) {
      adicionarPendencia(
        pendencias,
        pendenciasPorCampo,
        'routing_mode',
        `Modo de roteamento inválido. Permitidos: ${ROUTING_MODES_VALIDOS.join(', ')}.`
      )
    }

    const limVtrRaw = String(d.limite_viaturas ?? '').trim()
    if (limVtrRaw !== '') {
      const n = Number(limVtrRaw)
      if (Number.isNaN(n) || n < 1) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'limite_viaturas', 'Limite de viaturas deve ser >= 1.')
      }
    }

    const limUsrRaw = String(d.limite_usuarios ?? '').trim()
    if (limUsrRaw !== '') {
      const n = Number(limUsrRaw)
      if (Number.isNaN(n) || n < 1) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'limite_usuarios', 'Limite de usuários deve ser >= 1.')
      }
    }

    const timeoutRaw = String(d.routing_timeout_ms ?? '').trim()
    if (timeoutRaw !== '') {
      const n = Number(timeoutRaw)
      if (Number.isNaN(n) || n < 500 || n > 60000) {
        adicionarPendencia(pendencias, pendenciasPorCampo, 'routing_timeout_ms', 'Timeout deve ficar entre 500 e 60000 ms.')
      }
    }
  }

  return {
    valido: pendencias.length === 0,
    pendencias,
    pendenciasPorCampo,
  }
}

export function criarItensTriagemImportacao({
  escopo,
  erros = [],
  linhasOriginaisPorNumero = null,
  instituicaoIdContexto = null,
}) {
  const cfg = obterConfigTriagemEscopo(escopo)

  return (Array.isArray(erros) ? erros : []).map((err, idx) => {
    const numLinha = Number(err?.linha ?? idx + 1)
    const baseDados =
      linhasOriginaisPorNumero instanceof Map && linhasOriginaisPorNumero.has(numLinha)
        ? { ...linhasOriginaisPorNumero.get(numLinha) }
        : err?.dados && typeof err.dados === 'object'
          ? { ...err.dados }
          : {}

    if (cfg.exigeInstituicaoId && !baseDados.instituicao_id && instituicaoIdContexto) {
      baseDados.instituicao_id = instituicaoIdContexto
    }

    const reval = revalidarItemTriagem({
      escopo: cfg.escopo,
      dados: baseDados,
      instituicaoIdContexto,
    })

    const motivosOriginais = Array.isArray(err?.motivos) ? err.motivos : []
    const pendenciasCombinadas =
      reval.pendencias.length > 0
        ? reval.pendencias
        : motivosOriginais.map((m) => ({ campo: '_geral', mensagem: String(m) }))

    return {
      idTriagem: `${cfg.escopo}-linha-${numLinha}-${idx}`,
      escopo: cfg.escopo,
      tabela: cfg.tabela,
      linha: numLinha,
      dados: baseDados,
      motivosIniciais: motivosOriginais,
      pendencias: pendenciasCombinadas,
      pendenciasPorCampo: reval.pendenciasPorCampo,
      valido: reval.valido,
      salvo: false,
      erroPersistencia: null,
    }
  })
}

function montarPayloadTabela({ escopo, dados, instituicaoIdContexto = null }) {
  const cfg = obterConfigTriagemEscopo(escopo)
  const d = { ...dados }

  if (cfg.escopo === 'frota') {
    const estado = normalizarMaiuscula(d.estado || d.base_uf)
    const cidade = normalizarMaiuscula(d.cidade || d.base_cidade)
    const kmRaw = String(d.km_atual ?? '').trim()
    const kmNum = kmRaw !== '' ? Math.max(0, Math.floor(Number(kmRaw.replace(',', '.')))) : 0
    const bApp = parseBoolTriagem(d.possui_app, true).valor
    const bPool = parseBoolObrigatorioTriagem(d.compartilhado_pool).valor
    const bExt = parseBoolObrigatorioTriagem(d.recurso_externo).valor
    const bAtivo = parseBoolTriagem(d.ativo, true).valor
    const instId = normalizarTexto(d.instituicao_id || instituicaoIdContexto) || null

    return {
      prefixo: normalizarMaiuscula(d.prefixo),
      placa: normalizarMaiuscula(d.placa).replace(/[^A-Z0-9]/g, '') || null,
      tipo: normalizarMaiuscula(d.tipo),
      status: normalizarMaiuscula(d.status || 'DISPONIVEL'),
      estado,
      cidade,
      base_uf: estado,
      base_cidade: cidade,
      km_atual: String(Number.isNaN(kmNum) ? 0 : kmNum),
      possui_app: bApp,
      compartilhado_pool: bPool,
      recurso_externo: bExt,
      ativo: bAtivo,
      ativa: bAtivo,
      instituicao_id: instId,
      cadastrado_por_instituicao_id: instId,
    }
  }

  if (cfg.escopo === 'bases') {
    const latRaw = String(d.latitude ?? '').trim()
    const lngRaw = String(d.longitude ?? '').trim()
    const latVal = latRaw !== '' ? Number(latRaw.replace(',', '.')) : null
    const lngVal = lngRaw !== '' ? Number(lngRaw.replace(',', '.')) : null
    const instId = normalizarTexto(d.instituicao_id || instituicaoIdContexto) || null
    const regId = normalizarTexto(d.regional_saude_id) || null

    return {
      instituicao_id: instId,
      regional_saude_id: regId,
      nome: normalizarMaiuscula(d.nome),
      central_regulacao: normalizarMaiuscula(d.central_regulacao) || null,
      sede: normalizarMaiuscula(d.sede) || null,
      cep: normalizarTexto(d.cep).replace(/\D/g, '') || null,
      logradouro: normalizarMaiuscula(d.logradouro) || null,
      numero: normalizarMaiuscula(d.numero) || null,
      bairro: normalizarMaiuscula(d.bairro) || null,
      cidade: normalizarMaiuscula(d.cidade),
      uf: normalizarMaiuscula(d.uf),
      latitude: latVal !== null && !Number.isNaN(latVal) ? latVal : null,
      longitude: lngVal !== null && !Number.isNaN(lngVal) ? lngVal : null,
      ativa: parseBoolTriagem(d.ativa, true).valor,
    }
  }

  if (cfg.escopo === 'gestor') {
    const cargo = normalizarMaiuscula(d.cargo)
    const funcaoVtr = normalizarMaiuscula(d.funcao_vtr) || null
    const exigeCrm = cargo === 'MEDICO REGULADOR' || funcaoVtr === 'MEDICO'
    const exigeCoren = funcaoVtr === 'ENFERMEIRO' || funcaoVtr === 'TECNICO'
    const pedeCorenOpcional = !exigeCoren && cargo === 'TARM'

    return {
      id: normalizarTexto(d.id) || undefined,
      nome_completo: normalizarMaiuscula(d.nome_completo),
      cargo,
      funcao_vtr: funcaoVtr,
      crm_numero: exigeCrm ? normalizarMaiuscula(d.crm_numero) || null : null,
      crm_uf: exigeCrm ? normalizarMaiuscula(d.crm_uf) || null : null,
      coren_numero: exigeCoren || pedeCorenOpcional ? normalizarMaiuscula(d.coren_numero) || null : null,
      coren_uf: exigeCoren || pedeCorenOpcional ? normalizarMaiuscula(d.coren_uf) || null : null,
      matricula: normalizarMatriculaMin5(d.matricula) || null,
      cpf: normalizarTexto(d.cpf).replace(/\D/g, '') || null,
      email: normalizarTexto(d.email).toLowerCase() || null,
      base: normalizarMaiuscula(d.base) || '',
      municipio_lotacao: normalizarMaiuscula(d.municipio_lotacao) || '',
      ativo: parseBoolTriagem(d.ativo, true).valor,
      instituicao_id: normalizarTexto(d.instituicao_id || instituicaoIdContexto) || null,
    }
  }

  if (cfg.escopo === 'regionais') {
    const municipios = parseListaMunicipios(d.municipios)
    const municipioSede = normalizarMaiuscula(d.municipio_sede) || null

    return {
      uf: normalizarMaiuscula(d.uf),
      codigo: normalizarMaiuscula(d.codigo) || null,
      nome: normalizarMaiuscula(d.nome),
      municipio_sede: municipioSede,
      municipios,
      ativa: parseBoolTriagem(d.ativa, true).valor,
    }
  }

  const limVtrRaw = String(d.limite_viaturas ?? '').trim()
  const limUsrRaw = String(d.limite_usuarios ?? '').trim()
  const timeoutRaw = String(d.routing_timeout_ms ?? '').trim()

  return {
    nome: normalizarMaiuscula(d.nome),
    sigla: normalizarMaiuscula(d.sigla) || null,
    uf: normalizarMaiuscula(d.uf) || null,
    municipio: normalizarMaiuscula(d.municipio) || null,
    ativa: parseBoolTriagem(d.ativa, true).valor,
    limite_viaturas: limVtrRaw !== '' ? Math.floor(Number(limVtrRaw)) : 50,
    limite_usuarios: limUsrRaw !== '' ? Math.floor(Number(limUsrRaw)) : 300,
    routing_enabled: parseBoolTriagem(d.routing_enabled, false).valor,
    routing_mode: normalizarMaiuscula(d.routing_mode || 'OSRM_DEFAULT'),
    routing_url: normalizarTexto(d.routing_url) || null,
    routing_timeout_ms: timeoutRaw !== '' ? Math.floor(Number(timeoutRaw)) : 3000,
    observacoes_plataforma: normalizarMaiuscula(d.observacoes_plataforma) || null,
  }
}

export async function salvarItemTriagemNoBanco({
  item,
  perfil = null,
  instituicaoIdContexto = null,
  onPersistirRegistro = null,
}) {
  const cfg = obterConfigTriagemEscopo(item?.escopo)
  const dadosAtuais = item?.dados || {}

  const reval = revalidarItemTriagem({
    escopo: cfg.escopo,
    dados: dadosAtuais,
    instituicaoIdContexto,
  })

  if (!reval.valido) {
    return {
      ok: false,
      valido: false,
      pendencias: reval.pendencias,
      pendenciasPorCampo: reval.pendenciasPorCampo,
      erro: 'Ainda existem pendências neste registro antes de salvar.',
    }
  }

  const payload = montarPayloadTabela({
    escopo: cfg.escopo,
    dados: dadosAtuais,
    instituicaoIdContexto,
  })

  let registroSalvo = null

  if (typeof onPersistirRegistro === 'function') {
    registroSalvo = await onPersistirRegistro({
      escopo: cfg.escopo,
      tabela: cfg.tabela,
      dados: dadosAtuais,
      payload,
      item,
    })
  } else {
    if (cfg.escopo === 'gestor' && !payload.id) {
      return {
        ok: false,
        valido: true,
        pendencias: [],
        pendenciasPorCampo: {},
        erro: 'Para criar perfil em perfis (vinculado a auth.users), informe onPersistirRegistro ou o id do usuário autenticado.',
      }
    }

    const { data, error } = await supabase
      .from(cfg.tabela)
      .insert(payload)
      .select()
      .single()

    if (error) {
      return {
        ok: false,
        valido: true,
        pendencias: [],
        pendenciasPorCampo: {},
        erro: error.message || `Erro ao salvar em ${cfg.tabela}.`,
      }
    }

    registroSalvo = data
  }

  const registroId =
    registroSalvo?.id != null
      ? String(registroSalvo.id)
      : payload.id != null
        ? String(payload.id)
        : null

  if (perfil) {
    await registrarAuditoria({
      perfil,
      tabela: cfg.tabela,
      registroId,
      acao: 'CRIACAO',
      campo: `TRIAGEM_IMPORTACAO_${cfg.escopo.toUpperCase()}`,
      valorAnterior: null,
      valorNovo: JSON.stringify({
        linha_planilha: item?.linha ?? null,
        ...payload,
      }),
      origem: 'PAINEL_WEB',
    })
  }

  return {
    ok: true,
    valido: true,
    pendencias: [],
    pendenciasPorCampo: {},
    registro: registroSalvo,
  }
}
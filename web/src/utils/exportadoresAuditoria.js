import { supabase } from '../lib/supabase'

function escaparXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function escaparCsv(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ')
  return `"${s.replace(/"/g, '""')}"`
}

function baixarBlob(conteudo, nomeArquivo, mimeType) {
  const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function formatarConselhoAuditor(auditor) {
  if (!auditor) return ''
  const crmNum = String(auditor.crm_numero || '').trim().toUpperCase()
  const crmUf = String(auditor.crm_uf || '').trim().toUpperCase()
  const corenNum = String(auditor.coren_numero || '').trim().toUpperCase()
  const corenUf = String(auditor.coren_uf || '').trim().toUpperCase()

  const partes = []
  if (crmNum && crmUf) partes.push(`CRM ${crmNum}/${crmUf}`)
  else if (crmNum) partes.push(`CRM ${crmNum}`)

  if (corenNum && corenUf) partes.push(`COREN ${corenNum}/${corenUf}`)
  else if (corenNum) partes.push(`COREN ${corenNum}`)

  return partes.join(' • ')
}

function montarCabecalhoRodapeTexto(auditor, filtrosResumo, geradoEmStr) {
  const conselhoStr = formatarConselhoAuditor(auditor)
  const conselhoTrecho = conselhoStr ? ` | CONSELHO: ${conselhoStr}` : ''
  const cabecalho = [
    'QTH LOGS — RELATÓRIO DE AUDITORIA OPERACIONAL (SOMENTE LEITURA)',
    `GERADO POR: ${auditor?.nome || '—'} | CARGO: ${auditor?.cargo || '—'}${conselhoTrecho} | MATRÍCULA: ${auditor?.matricula || '—'} | E-MAIL: ${auditor?.email || '—'} | BASE: ${auditor?.base || '—'}`,
    `DATA/HORA DE EMISSÃO: ${geradoEmStr} | FILTROS: ${filtrosResumo || 'NENHUM'}`,
  ].join('\n')

  const rodapeConselho = conselhoStr ? ` (${conselhoStr})` : ''
  const rodape = `DOCUMENTO GERADO EM MODO SOMENTE LEITURA POR ${auditor?.nome || '—'} (${auditor?.cargo || '—'})${rodapeConselho} • E-MAIL: ${auditor?.email || '—'} • EMISSÃO: ${geradoEmStr}`

  return { cabecalho, rodape, conselhoStr }
}

function construirLinhasTabela(ocorrencias) {
  return ocorrencias.map((oc) => ({
    numero: oc.numero_ocorrencia || 'S/N',
    abertura: oc.criadoEmFormatado || '—',
    status: oc.status_ocorrencia || '—',
    prioridade: oc.prioridade || '—',
    natureza: oc.tipo_atendimento || 'PRIMÁRIO',
    motivo: oc.motivo || '—',
    municipio: oc.municipioConsolidado || '—',
    endereco: oc.enderecoConsolidado || '—',
    viaturas: (oc.prefixosConsolidados || []).join(', ') || '—',
    vitimas: oc.numero_vitimas ?? 1,
    codigoJ: oc.codigo_j || '—',
    codigoQta: oc.codigo_qta || '—',
    imv: oc.protocolo_imv ? 'SIM' : 'NÃO',
    qtaPendente: oc.encerrada_com_qta_pendente ? 'SIM' : 'NÃO',
    eventosFluxo: (oc.linhaDoTempo || []).length,
  }))
}

export function exportarAuditoriaCsv({ ocorrencias, auditor, filtrosResumo }) {
  const geradoEmStr = new Date().toLocaleString('pt-BR')
  const { cabecalho, rodape } = montarCabecalhoRodapeTexto(auditor, filtrosResumo, geradoEmStr)
  const linhas = construirLinhasTabela(ocorrencias)

  const colunas = [
    'Nº Ocorrência',
    'Data/Hora Abertura',
    'Status',
    'Prioridade',
    'Natureza',
    'Motivo',
    'Município',
    'Endereço / Rota',
    'Viaturas',
    'Vítimas',
    'Código J',
    'Código QTA',
    'IMV',
    'QTA Pendente',
    'Qtd. Eventos Fluxo',
  ]

  const partes = [
    ...cabecalho.split('\n').map((linha) => escaparCsv(linha)),
    '',
    colunas.map(escaparCsv).join(';'),
    ...linhas.map((r) =>
      [
        r.numero,
        r.abertura,
        r.status,
        r.prioridade,
        r.natureza,
        r.motivo,
        r.municipio,
        r.endereco,
        r.viaturas,
        r.vitimas,
        r.codigoJ,
        r.codigoQta,
        r.imv,
        r.qtaPendente,
        r.eventosFluxo,
      ]
        .map(escaparCsv)
        .join(';')
    ),
    '',
    escaparCsv(rodape),
  ]

  baixarBlob(
    `\uFEFF${partes.join('\r\n')}`,
    `auditoria-qth-logs-${Date.now()}.csv`,
    'text/csv;charset=utf-8;'
  )
}

export function exportarAuditoriaExcel({ ocorrencias, auditor, filtrosResumo }) {
  const geradoEmStr = new Date().toLocaleString('pt-BR')
  const { cabecalho, rodape } = montarCabecalhoRodapeTexto(auditor, filtrosResumo, geradoEmStr)
  const linhas = construirLinhasTabela(ocorrencias)

  const headers = [
    'Nº Ocorrência',
    'Data/Hora Abertura',
    'Status',
    'Prioridade',
    'Natureza',
    'Motivo',
    'Município',
    'Endereço / Rota',
    'Viaturas',
    'Vítimas',
    'Código J',
    'Código QTA',
    'IMV',
    'QTA Pendente',
    'Qtd. Eventos Fluxo',
  ]

  const rowsXml = [
    ...cabecalho.split('\n').map(
      (txt) => `<Row><Cell><Data ss:Type="String">${escaparXml(txt)}</Data></Cell></Row>`
    ),
    '<Row/>',
    `<Row>${headers.map((h) => `<Cell><Data ss:Type="String">${escaparXml(h)}</Data></Cell>`).join('')}</Row>`,
    ...linhas.map((r) => {
      const vals = [
        r.numero,
        r.abertura,
        r.status,
        r.prioridade,
        r.natureza,
        r.motivo,
        r.municipio,
        r.endereco,
        r.viaturas,
        r.vitimas,
        r.codigoJ,
        r.codigoQta,
        r.imv,
        r.qtaPendente,
        r.eventosFluxo,
      ]
      return `<Row>${vals.map((v) => `<Cell><Data ss:Type="String">${escaparXml(v)}</Data></Cell>`).join('')}</Row>`
    }),
    '<Row/>',
    `<Row><Cell><Data ss:Type="String">${escaparXml(rodape)}</Data></Cell></Row>`,
  ].join('')

  const workbookXml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Auditoria QTH Logs">
    <Table>
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`

  baixarBlob(
    workbookXml,
    `auditoria-qth-logs-${Date.now()}.xls`,
    'application/vnd.ms-excel;charset=utf-8;'
  )
}

export function exportarAuditoriaWord({ ocorrencias, auditor, filtrosResumo }) {
  const geradoEmStr = new Date().toLocaleString('pt-BR')
  const { rodape, conselhoStr } = montarCabecalhoRodapeTexto(auditor, filtrosResumo, geradoEmStr)
  const linhas = construirLinhasTabela(ocorrencias)

  const linhasHtml = linhas
    .map(
      (r) => `
      <tr>
        <td>${escaparXml(r.numero)}</td>
        <td>${escaparXml(r.abertura)}</td>
        <td>${escaparXml(r.status)}</td>
        <td>${escaparXml(r.prioridade)}</td>
        <td>${escaparXml(r.municipio)}</td>
        <td>${escaparXml(r.viaturas)}</td>
        <td>${escaparXml(r.motivo)}</td>
        <td>${escaparXml(r.codigoJ)} / ${escaparXml(r.codigoQta)}</td>
      </tr>`
    )
    .join('')

  const conselhoHtml = conselhoStr ? ` • <strong>Conselho:</strong> ${escaparXml(conselhoStr)}` : ''

  const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>Auditoria QTH Logs</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 10pt; color: #111827; }
    .header-box { border-bottom: 2px solid #ea580c; padding-bottom: 8px; margin-bottom: 14px; font-size: 9pt; }
    .footer-box { border-top: 1px solid #9ca3af; padding-top: 8px; margin-top: 18px; font-size: 8.5pt; color: #4b5563; }
    table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
    th, td { border: 1px solid #cbd5e1; padding: 5px; text-align: left; }
    th { background-color: #f1f5f9; }
  </style>
</head>
<body>
  <div class="header-box">
    <strong>QTH LOGS — RELATÓRIO DE AUDITORIA (SOMENTE LEITURA)</strong><br/>
    <strong>Auditor/Responsável:</strong> ${escaparXml(auditor?.nome)} (${escaparXml(auditor?.cargo)})${conselhoHtml} • <strong>Matrícula:</strong> ${escaparXml(auditor?.matricula)} • <strong>E-mail:</strong> ${escaparXml(auditor?.email)}<br/>
    <strong>Emitido em:</strong> ${escaparXml(geradoEmStr)} • <strong>Filtros:</strong> ${escaparXml(filtrosResumo || 'NENHUM')}
  </div>
  <table>
    <thead>
      <tr>
        <th>Nº OC</th>
        <th>Abertura</th>
        <th>Status</th>
        <th>Prioridade</th>
        <th>Município</th>
        <th>Viaturas</th>
        <th>Motivo</th>
        <th>J / QTA</th>
      </tr>
    </thead>
    <tbody>${linhasHtml}</tbody>
  </table>
  <div class="footer-box">${escaparXml(rodape)}</div>
</body>
</html>`

  baixarBlob(
    `\uFEFF${docHtml}`,
    `auditoria-qth-logs-${Date.now()}.doc`,
    'application/msword;charset=utf-8;'
  )
}

export async function gerarPdfAuditoriaAssinadoServidor({
  ocorrencias,
  ocorrenciaDetalhe,
  rasSelecionada = null,
  filtrosResumo,
  auditor = null,
}) {
  const {
    data: { session },
  } = await supabase.auth.getSession()

  const accessToken = session?.access_token
  if (!accessToken) {
    throw new Error('Sessão expirada. Faça login novamente para gerar o PDF assinado.')
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

  const response = await fetch(`${supabaseUrl}/functions/v1/auditoria-pdf-assinado`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      ocorrenciaIds: (ocorrencias || []).map((o) => o.id),
      ocorrenciaDetalheId: ocorrenciaDetalhe?.id || null,
      rasSelecionadaId: rasSelecionada?.id || null,
      rasRecurso: rasSelecionada?.recurso || null,
      rasPacienteKey: rasSelecionada?.pacienteKey || null,
      rasPacienteLabel: rasSelecionada?.paciente || null,
      rasDados: rasSelecionada?.dados || null,
      filtrosResumo,
      auditorConselho: formatarConselhoAuditor(auditor) || null,
    }),
  })

  if (!response.ok) {
    const errPayload = await response.json().catch(() => ({}))
    throw new Error(errPayload?.erro || `Falha ao gerar PDF assinado (${response.status}).`)
  }

  const sha256 = response.headers.get('X-Audit-Sha256') || ''
  const assinatura = response.headers.get('X-Audit-Signature') || ''
  const algoritmo = response.headers.get('X-Audit-Algo') || ''
  const codigo = response.headers.get('X-Audit-Code') || `AUD-${Date.now()}`

  const sufixoIndividual = rasSelecionada
    ? `-${String(rasSelecionada.recurso || 'REC').replace(/[^a-zA-Z0-9_-]/g, '_')}-${String(rasSelecionada.pacienteKey || 'PAC').replace(/[^a-zA-Z0-9_-]/g, '_')}`
    : ''

  const pdfBlob = await response.blob()
  baixarBlob(pdfBlob, `auditoria-qth-logs-${codigo}${sufixoIndividual}.pdf`, 'application/pdf')

  return {
    sha256,
    assinatura,
    algoritmo,
    codigo,
  }
}

export async function verificarAutenticidadePdfServidor(arquivoPdf) {
  const arrayBuffer = await arquivoPdf.arrayBuffer()
  const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer)
  const sha256Local = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  const {
    data: { session },
  } = await supabase.auth.getSession()

  const accessToken = session?.access_token
  if (!accessToken) {
    throw new Error('Sessão expirada. Faça login novamente para verificar o arquivo.')
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

  const response = await fetch(`${supabaseUrl}/functions/v1/auditoria-pdf-assinado`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      acao: 'VERIFICAR_HASH',
      sha256: sha256Local,
    }),
  })

  if (!response.ok) {
    const errPayload = await response.json().catch(() => ({}))
    throw new Error(errPayload?.erro || 'Falha ao consultar verificação do hash.')
  }

  const resultado = await response.json()
  return {
    ...resultado,
    sha256Local,
  }
}
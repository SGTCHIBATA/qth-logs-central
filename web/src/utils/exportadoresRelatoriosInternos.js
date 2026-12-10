import { registrarAuditoria } from '../lib/auditoria'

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

function obterAutorLabel(perfil) {
  return (
    String(perfil?.nome_completo || perfil?.email || 'OPERADOR')
      .trim()
      .toUpperCase() || 'OPERADOR'
  )
}

function montarMetadadosRelatorio({ titulo, subtitulo, filtrosResumo, totalRegistros, perfil }) {
  const geradoEm = new Date().toLocaleString('pt-BR')
  const autor = obterAutorLabel(perfil)
  const cargo = String(perfil?.cargo || 'OPERACIONAL').trim().toUpperCase()
  const filtrosTexto = String(filtrosResumo || 'NENHUM').trim()

  return {
    geradoEm,
    autor,
    cargo,
    filtrosTexto,
    totalRegistros: Number(totalRegistros ?? 0),
    titulo: String(titulo || 'RELATÓRIO INTERNO — QTH LOGS').trim().toUpperCase(),
    subtitulo: String(subtitulo || '').trim(),
  }
}

async function auditarExportacaoInterna({ perfil, tabelaAuditoria, formato, filtrosResumo, totalRegistros }) {
  if (!perfil || !tabelaAuditoria) return
  await registrarAuditoria({
    perfil,
    tabela: tabelaAuditoria,
    registroId: null,
    acao: `EXPORTAR_${String(formato || 'RELATORIO').toUpperCase()}`,
    campo: 'RELATORIO_INTERNO',
    valorAnterior: null,
    valorNovo: `Registros: ${totalRegistros} | Filtros: ${filtrosResumo || 'NENHUM'}`,
    origem: 'PAINEL_WEB',
  })
}

export async function exportarRelatorioInternoCsv({
  titulo,
  subtitulo,
  tabelaAuditoria,
  nomeArquivoBase = 'relatorio-qth',
  colunas = [],
  linhas = [],
  filtrosResumo = '',
  perfil = null,
}) {
  const meta = montarMetadadosRelatorio({
    titulo,
    subtitulo,
    filtrosResumo,
    totalRegistros: linhas.length,
    perfil,
  })

  const cabecalhoLinhas = [
    meta.titulo,
    meta.subtitulo ? `ESCOPO: ${meta.subtitulo}` : null,
    `GERADO POR: ${meta.autor} (${meta.cargo}) • EMISSÃO: ${meta.geradoEm} • TOTAL: ${meta.totalRegistros}`,
    `FILTROS APLICADOS: ${meta.filtrosTexto}`,
  ].filter(Boolean)

  const linhasCsv = linhas.map((linha) =>
    colunas.map((col) => escaparCsv(linha?.[col.chave] ?? '—')).join(';')
  )

  const conteudo = [
    ...cabecalhoLinhas.map((l) => escaparCsv(l)),
    '',
    colunas.map((c) => escaparCsv(c.rotulo)).join(';'),
    ...linhasCsv,
    '',
    escaparCsv(`RELATÓRIO INTERNO QTH LOGS • ${meta.autor} • ${meta.geradoEm}`),
  ].join('\r\n')

  baixarBlob(`\uFEFF${conteudo}`, `${nomeArquivoBase}-${Date.now()}.csv`, 'text/csv;charset=utf-8;')
  await auditarExportacaoInterna({
    perfil,
    tabelaAuditoria,
    formato: 'CSV',
    filtrosResumo: meta.filtrosTexto,
    totalRegistros: meta.totalRegistros,
  })
}

export async function exportarRelatorioInternoExcel({
  titulo,
  subtitulo,
  tabelaAuditoria,
  nomeArquivoBase = 'relatorio-qth',
  nomeAba = 'Relatório',
  colunas = [],
  linhas = [],
  filtrosResumo = '',
  perfil = null,
}) {
  const meta = montarMetadadosRelatorio({
    titulo,
    subtitulo,
    filtrosResumo,
    totalRegistros: linhas.length,
    perfil,
  })

  const cabecalhoLinhas = [
    meta.titulo,
    meta.subtitulo ? `ESCOPO: ${meta.subtitulo}` : null,
    `GERADO POR: ${meta.autor} (${meta.cargo}) • EMISSÃO: ${meta.geradoEm} • TOTAL: ${meta.totalRegistros}`,
    `FILTROS APLICADOS: ${meta.filtrosTexto}`,
  ].filter(Boolean)

  const rowsXml = [
    ...cabecalhoLinhas.map(
      (txt) => `<Row><Cell><Data ss:Type="String">${escaparXml(txt)}</Data></Cell></Row>`
    ),
    '<Row/>',
    `<Row>${colunas.map((c) => `<Cell><Data ss:Type="String">${escaparXml(c.rotulo)}</Data></Cell>`).join('')}</Row>`,
    ...linhas.map((linha) => {
      const celulas = colunas
        .map((c) => `<Cell><Data ss:Type="String">${escaparXml(linha?.[c.chave] ?? '—')}</Data></Cell>`)
        .join('')
      return `<Row>${celulas}</Row>`
    }),
    '<Row/>',
    `<Row><Cell><Data ss:Type="String">${escaparXml(`RELATÓRIO INTERNO QTH LOGS • ${meta.autor} • ${meta.geradoEm}`)}</Data></Cell></Row>`,
  ].join('')

  const abaLimpa = String(nomeAba || 'Relatório').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Relatório'
  const workbookXml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${escaparXml(abaLimpa)}">
    <Table>
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`

  baixarBlob(workbookXml, `${nomeArquivoBase}-${Date.now()}.xls`, 'application/vnd.ms-excel;charset=utf-8;')
  await auditarExportacaoInterna({
    perfil,
    tabelaAuditoria,
    formato: 'EXCEL',
    filtrosResumo: meta.filtrosTexto,
    totalRegistros: meta.totalRegistros,
  })
}

export async function exportarRelatorioInternoWord({
  titulo,
  subtitulo,
  tabelaAuditoria,
  nomeArquivoBase = 'relatorio-qth',
  colunas = [],
  linhas = [],
  filtrosResumo = '',
  perfil = null,
}) {
  const meta = montarMetadadosRelatorio({
    titulo,
    subtitulo,
    filtrosResumo,
    totalRegistros: linhas.length,
    perfil,
  })

  const thHtml = colunas.map((c) => `<th>${escaparXml(c.rotulo)}</th>`).join('')
  const trHtml = linhas
    .map(
      (linha) =>
        `<tr>${colunas.map((c) => `<td>${escaparXml(linha?.[c.chave] ?? '—')}</td>`).join('')}</tr>`
    )
    .join('')

  const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escaparXml(meta.titulo)}</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 10pt; color: #111827; }
    .cabecalho { border-bottom: 2px solid #ea580c; padding-bottom: 8px; margin-bottom: 12px; font-size: 9pt; }
    .filtros { background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px 8px; margin-bottom: 12px; font-size: 8.5pt; }
    table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
    th, td { border: 1px solid #cbd5e1; padding: 5px; text-align: left; }
    th { background: #f1f5f9; font-weight: bold; }
    .rodape { border-top: 1px solid #94a3b8; padding-top: 6px; margin-top: 14px; font-size: 8pt; color: #475569; }
  </style>
</head>
<body>
  <div class="cabecalho">
    <strong>${escaparXml(meta.titulo)}</strong><br/>
    ${meta.subtitulo ? `<span>${escaparXml(meta.subtitulo)}</span><br/>` : ''}
    <span><strong>Gerado por:</strong> ${escaparXml(meta.autor)} (${escaparXml(meta.cargo)}) • <strong>Emissão:</strong> ${escaparXml(meta.geradoEm)} • <strong>Registros:</strong> ${meta.totalRegistros}</span>
  </div>
  <div class="filtros"><strong>Filtros:</strong> ${escaparXml(meta.filtrosTexto)}</div>
  <table>
    <thead><tr>${thHtml}</tr></thead>
    <tbody>${trHtml}</tbody>
  </table>
  <div class="rodape">QTH Logs • Uso Interno • Gerado por ${escaparXml(meta.autor)} em ${escaparXml(meta.geradoEm)}</div>
</body>
</html>`

  baixarBlob(`\uFEFF${docHtml}`, `${nomeArquivoBase}-${Date.now()}.doc`, 'application/msword;charset=utf-8;')
  await auditarExportacaoInterna({
    perfil,
    tabelaAuditoria,
    formato: 'WORD',
    filtrosResumo: meta.filtrosTexto,
    totalRegistros: meta.totalRegistros,
  })
}

export async function exportarRelatorioInternoPdfImpressao({
  titulo,
  subtitulo,
  tabelaAuditoria,
  colunas = [],
  linhas = [],
  filtrosResumo = '',
  perfil = null,
}) {
  const meta = montarMetadadosRelatorio({
    titulo,
    subtitulo,
    filtrosResumo,
    totalRegistros: linhas.length,
    perfil,
  })

  const janela = window.open('', '_blank', 'width=1024,height=768')
  if (!janela) {
    throw new Error('Bloqueador de pop-up impediu a abertura da visualização de impressão/PDF.')
  }

  const thHtml = colunas.map((c) => `<th>${escaparXml(c.rotulo)}</th>`).join('')
  const trHtml = linhas
    .map(
      (linha) =>
        `<tr>${colunas.map((c) => `<td>${escaparXml(linha?.[c.chave] ?? '—')}</td>`).join('')}</tr>`
    )
    .join('')

  janela.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escaparXml(meta.titulo)}</title>
  <style>
    @page { size: landscape; margin: 12mm; }
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; }
    .topo { border-bottom: 2px solid #ea580c; padding-bottom: 8px; margin-bottom: 10px; }
    .topo h1 { font-size: 14pt; margin: 0 0 4px 0; text-transform: uppercase; }
    .meta { font-size: 8.5pt; color: #334155; }
    .filtros { background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px 8px; margin-bottom: 10px; font-size: 8.5pt; }
    table { width: 100%; border-collapse: collapse; font-size: 8pt; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
    th { background: #f1f5f9; font-weight: bold; }
    .rodape { margin-top: 10px; font-size: 7.5pt; color: #64748b; }
  </style>
</head>
<body>
  <div class="topo">
    <h1>${escaparXml(meta.titulo)}</h1>
    <div class="meta">
      ${meta.subtitulo ? `${escaparXml(meta.subtitulo)} • ` : ''}
      <strong>Gerado por:</strong> ${escaparXml(meta.autor)} (${escaparXml(meta.cargo)}) •
      <strong>Emissão:</strong> ${escaparXml(meta.geradoEm)} •
      <strong>Registros:</strong> ${meta.totalRegistros}
    </div>
  </div>
  <div class="filtros"><strong>Filtros:</strong> ${escaparXml(meta.filtrosTexto)}</div>
  <table>
    <thead><tr>${thHtml}</tr></thead>
    <tbody>${trHtml}</tbody>
  </table>
  <div class="rodape">QTH Logs • Relatório Operacional Interno • ${escaparXml(meta.autor)} • ${escaparXml(meta.geradoEm)}</div>
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 200);
    };
  </script>
</body>
</html>`)
  janela.document.close()

  await auditarExportacaoInterna({
    perfil,
    tabelaAuditoria,
    formato: 'PDF_IMPRESSAO',
    filtrosResumo: meta.filtrosTexto,
    totalRegistros: meta.totalRegistros,
  })
}
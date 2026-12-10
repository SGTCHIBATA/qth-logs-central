import { registrarAuditoria } from '../lib/auditoria'
import cidadesData from '../data/cidades.json'

export const UFS_BRASIL = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS',
  'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC',
  'SP', 'SE', 'TO',
]

export const TIPOS_VIATURA_VALIDOS = [
  'USA',
  'USB',
  'MOTOLANCIA',
  'AEROMEDICO',
  'EMBARCACAO',
  'VIR',
  'APOIO',
]

export const STATUS_VIATURA_VALIDOS = [
  'DISPONIVEL',
  'EMPENHADA',
  'QTI',
  'NO QTH',
  'QTI UNIDADE SAUDE',
  'NA UNIDADE SAUDE',
  'QTI BASE QAP',
  'EM MANUTENCAO',
  'INATIVA',
]

export const ROUTING_MODES_VALIDOS = [
  'OSRM_DEFAULT',
  'INSTITUTION_URL',
  'CENTRAL_SERVER',
]

export const CARGOS_PERFIL_VALIDOS = [
  'CONDUTOR',
  'RADIO OPERADOR',
  'MEDICO REGULADOR',
  'TARM',
  'ENFERMEIRO',
  'TECNICO',
  'MEDICO',
  'TRIPULANTE',
  'COORDENADOR',
  'GESTOR',
]

function escaparXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function decodificarEntidadesXml(str) {
  return String(str ?? '')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}

function letraColunaExcel(indexZeroBased) {
  let n = indexZeroBased + 1
  let letra = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    letra = String.fromCharCode(65 + rem) + letra
    n = Math.floor((n - 1) / 26)
  }
  return letra
}

function colunaExcelParaIndice(refCelula) {
  const match = String(refCelula || '').match(/^([A-Z]+)(\d+)$/i)
  if (!match) return -1
  const letras = match[1].toUpperCase()
  let idx = 0
  for (let i = 0; i < letras.length; i++) {
    idx = idx * 26 + (letras.charCodeAt(i) - 64)
  }
  return idx - 1
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    tbl[i] = c >>> 0
  }
  return tbl
})()

function calcularCrc32(bytes) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function criarZipStore(arquivos) {
  const encoder = new TextEncoder()
  const partes = []
  const diretorioCentral = []
  let offset = 0

  for (const item of arquivos) {
    const nomeBytes = encoder.encode(item.nome)
    const dadosBytes =
      item.dados instanceof Uint8Array
        ? item.dados
        : encoder.encode(String(item.dados ?? ''))
    const crc = calcularCrc32(dadosBytes)
    const tam = dadosBytes.length

    const localHeader = new Uint8Array(30 + nomeBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, 0, true)
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0x0021, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, tam, true)
    lv.setUint32(22, tam, true)
    lv.setUint16(26, nomeBytes.length, true)
    lv.setUint16(28, 0, true)
    localHeader.set(nomeBytes, 30)

    partes.push(localHeader, dadosBytes)

    const cdHeader = new Uint8Array(46 + nomeBytes.length)
    const cv = new DataView(cdHeader.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0x0021, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, tam, true)
    cv.setUint32(24, tam, true)
    cv.setUint16(28, nomeBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    cdHeader.set(nomeBytes, 46)

    diretorioCentral.push(cdHeader)
    offset += localHeader.length + dadosBytes.length
  }

  let cdTamanho = 0
  for (const cd of diretorioCentral) cdTamanho += cd.length

  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, arquivos.length, true)
  ev.setUint16(10, arquivos.length, true)
  ev.setUint32(12, cdTamanho, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const totalBytes = offset + cdTamanho + eocd.length
  const out = new Uint8Array(totalBytes)
  let pos = 0
  for (const p of partes) {
    out.set(p, pos)
    pos += p.length
  }
  for (const cd of diretorioCentral) {
    out.set(cd, pos)
    pos += cd.length
  }
  out.set(eocd, pos)
  return out
}

async function descomprimirDeflateRaw(compBytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([compBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    const buf = await new Response(stream).arrayBuffer()
    return new Uint8Array(buf)
  }
  throw new Error('Seu navegador não suporta descompressão Deflate nativamente.')
}

async function extrairArquivosZip(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer)
  const view = new DataView(arrayBuffer)
  const decoder = new TextDecoder('utf-8')
  const resultado = new Map()

  let eocdOffset = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Arquivo .xlsx inválido ou corrompido (cabeçalho ZIP não encontrado).')
  }

  const totalEntradas = view.getUint16(eocdOffset + 10, true)
  let cdPos = view.getUint32(eocdOffset + 16, true)

  for (let i = 0; i < totalEntradas; i++) {
    if (cdPos + 46 > bytes.length || view.getUint32(cdPos, true) !== 0x02014b50) break
    const metodo = view.getUint16(cdPos + 10, true)
    const tamComp = view.getUint32(cdPos + 20, true)
    const nomeLen = view.getUint16(cdPos + 28, true)
    const extraLen = view.getUint16(cdPos + 30, true)
    const commentLen = view.getUint16(cdPos + 32, true)
    const localHeaderOffset = view.getUint32(cdPos + 42, true)

    const nome = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nomeLen))

    if (localHeaderOffset + 30 <= bytes.length && view.getUint32(localHeaderOffset, true) === 0x04034b50) {
      const lNomeLen = view.getUint16(localHeaderOffset + 26, true)
      const lExtraLen = view.getUint16(localHeaderOffset + 28, true)
      const dataStart = localHeaderOffset + 30 + lNomeLen + lExtraLen
      const compBytes = bytes.subarray(dataStart, dataStart + tamComp)

      if (metodo === 0) {
        resultado.set(nome, decoder.decode(compBytes))
      } else if (metodo === 8) {
        const descompBytes = await descomprimirDeflateRaw(compBytes)
        resultado.set(nome, decoder.decode(descompBytes))
      }
    }

    cdPos += 46 + nomeLen + extraLen + commentLen
  }

  return resultado
}

function parsearLinhasPlanilhaXlsx(xmlPlanilha, sharedStrings = []) {
  if (!xmlPlanilha) return []
  const linhas = []
  const rowMatches = xmlPlanilha.match(/<row\b[^>]*>[\s\S]*?<\/row>/gi) || []

  for (const rowXml of rowMatches) {
    const rMatch = rowXml.match(/\br="(\d+)"/i)
    const rowNum = rMatch ? Number(rMatch[1]) : linhas.length + 1
    const valoresPorColuna = []

    const cellMatches = rowXml.match(/<c\b[^>]*>[\s\S]*?<\/c>|<c\b[^>]*\/>/gi) || []
    for (const cellXml of cellMatches) {
      const refMatch = cellXml.match(/\br="([A-Z]+\d+)"/i)
      const colIdx = refMatch ? colunaExcelParaIndice(refMatch[1]) : valoresPorColuna.length
      if (colIdx < 0) continue

      const tMatch = cellXml.match(/\bt="([^"]+)"/i)
      const tipoCelula = (tMatch ? tMatch[1] : '').toLowerCase()

      let valor = ''
      if (tipoCelula === 'inlinestr') {
        const isMatches = cellXml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/gi) || []
        valor = isMatches.map((m) => decodificarEntidadesXml(m.replace(/<\/?t\b[^>]*>/gi, ''))).join('')
      } else {
        const vMatch = cellXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i)
        const rawV = vMatch ? decodificarEntidadesXml(vMatch[1]) : ''
        if (tipoCelula === 's') {
          const idxStr = Number(rawV)
          valor = Number.isInteger(idxStr) && sharedStrings[idxStr] !== undefined ? sharedStrings[idxStr] : ''
        } else if (tipoCelula === 'b') {
          valor = rawV === '1' || rawV.toLowerCase() === 'true' ? 'SIM' : 'NÃO'
        } else {
          valor = rawV
        }
      }

      valoresPorColuna[colIdx] = String(valor ?? '').trim()
    }

    linhas.push({
      numeroLinha: rowNum,
      valores: valoresPorColuna,
    })
  }

  return linhas
}

function obterCidadesPorUfMapa() {
  const mapa = new Map()
  for (const uf of UFS_BRASIL) {
    mapa.set(uf, [])
  }
  const estados = Array.isArray(cidadesData?.estados) ? cidadesData.estados : []
  for (const est of estados) {
    const sigla = String(est?.sigla || '').trim().toUpperCase()
    if (!sigla) continue
    const cidadesLimpas = Array.from(
      new Set(
        (Array.isArray(est?.cidades) ? est.cidades : [])
          .map((c) => String(c || '').trim().toUpperCase())
          .filter(Boolean)
      )
    ).sort()
    mapa.set(sigla, cidadesLimpas)
  }
  return mapa
}

function montarSheetXml({ colunas, exemploRow, validacoes, maxLinhas = 200 }) {
  const sharedStrings = []
  const indiceShared = new Map()

  const addStr = (txt) => {
    const s = String(txt ?? '')
    if (indiceShared.has(s)) return indiceShared.get(s)
    const idx = sharedStrings.length
    sharedStrings.push(s)
    indiceShared.set(s, idx)
    return idx
  }

  const cidadesPorUf = obterCidadesPorUfMapa()
  const ufsOrdenadas = Array.from(cidadesPorUf.keys())

  const linhaCabecalho = colunas
    .map((col, idx) => {
      const ref = `${letraColunaExcel(idx)}1`
      const sIdx = addStr(col.campo)
      return `<c r="${ref}" t="s"><v>${sIdx}</v></c>`
    })
    .join('')

  const linhaExemplo = colunas
    .map((col, idx) => {
      const ref = `${letraColunaExcel(idx)}2`
      const val = exemploRow[col.campo] ?? ''
      if (col.tipoDado === 'numero') {
        const numLimpo = String(val).replace(',', '.')
        if (numLimpo !== '' && !Number.isNaN(Number(numLimpo))) {
          return `<c r="${ref}"><v>${escaparXml(numLimpo)}</v></c>`
        }
      }
      const sIdx = addStr(val)
      return `<c r="${ref}" t="s"><v>${sIdx}</v></c>`
    })
    .join('')

  const colsXml = `<cols>${colunas
    .map((col, idx) => {
      const cIdx = idx + 1
      const largura = Math.max(16, Math.min(42, String(col.campo).length + 10))
      return `<col min="${cIdx}" max="${cIdx}" width="${largura}" customWidth="1"/>`
    })
    .join('')}</cols>`

  const listaValidacoes = Array.isArray(validacoes) ? [...validacoes] : []
  const campoUfIndex = colunas.findIndex((c) => ['estado', 'uf'].includes(String(c.campo || '').toLowerCase()))
  const campoCidadeIndex = colunas.findIndex((c) => ['cidade', 'municipio_sede'].includes(String(c.campo || '').toLowerCase()))

  const dataValidationsXml =
    listaValidacoes.length > 0 || (campoUfIndex >= 0 && campoCidadeIndex >= 0)
      ? `<dataValidations count="${
          listaValidacoes.length + (campoUfIndex >= 0 && campoCidadeIndex >= 0 ? maxLinhas - 1 : 0)
        }">${listaValidacoes
          .map((v) => {
            const colIdx = colunas.findIndex((c) => c.campo === v.campo)
            if (colIdx < 0) return ''
            const colLetra = letraColunaExcel(colIdx)
            const sqref = `${colLetra}2:${colLetra}${maxLinhas}`
            if (v.tipo === 'lista') {
              const listaFormula = `"${v.opcoes.join(',')}"`
              return `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${sqref}"><formula1>${escaparXml(listaFormula)}</formula1></dataValidation>`
            }
            if (v.tipo === 'inteiro') {
              return `<dataValidation type="whole" operator="between" allowBlank="1" showErrorMessage="0" sqref="${sqref}"><formula1>${escaparXml(v.min ?? 0)}</formula1><formula2>${escaparXml(v.max ?? 999999999)}</formula2></dataValidation>`
            }
            if (v.tipo === 'decimal') {
              return `<dataValidation type="decimal" operator="between" allowBlank="1" showErrorMessage="0" sqref="${sqref}"><formula1>${escaparXml(v.min ?? -999999999)}</formula1><formula2>${escaparXml(v.max ?? 999999999)}</formula2></dataValidation>`
            }
            return ''
          })
          .filter(Boolean)
          .join('')}${
          campoUfIndex >= 0 && campoCidadeIndex >= 0
            ? Array.from({ length: maxLinhas - 1 }, (_, i) => {
                const linha = i + 2
                const refUf = `${letraColunaExcel(campoUfIndex)}${linha}`
                const refCidade = `${letraColunaExcel(campoCidadeIndex)}${linha}`
                const formulaIndireto = `=INDIRECT("UF_"&${refUf})`
                return `<dataValidation type="list" allowBlank="1" showInputMessage="1" promptTitle="Município por UF" prompt="Digite parte do nome e escolha na lista da UF informada." showErrorMessage="0" sqref="${refCidade}"><formula1>${escaparXml(formulaIndireto)}</formula1></dataValidation>`
              }).join('')
            : ''
        }</dataValidations>`
      : ''

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>
    <row r="1">${linhaCabecalho}</row>
    <row r="2">${linhaExemplo}</row>
  </sheetData>
  ${dataValidationsXml}
</worksheet>`

  const regrasHeaders = ['campo', 'obrigatorio', 'restricao_padrao', 'exemplo']
  const regrasRows = colunas.map((col, idx) => {
    const rNum = idx + 2
    const restricaoFinal =
      idx === campoCidadeIndex && campoUfIndex >= 0
        ? `${col.restricao} Menu suspenso vinculado à UF da linha via aba bloqueada Municipios_Por_UF.`
        : col.restricao
    const vals = [
      col.campo,
      col.obrigatorio ? 'SIM' : 'NÃO',
      restricaoFinal,
      String(exemploRow[col.campo] ?? ''),
    ]
    return `<row r="${rNum}">${vals
      .map((v, cIdx) => `<c r="${letraColunaExcel(cIdx)}${rNum}" t="s"><v>${addStr(v)}</v></c>`)
      .join('')}</row>`
  })

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView showGridLines="1" workbookViewId="0"/>
  </sheetViews>
  <cols>
    <col min="1" max="1" width="24" customWidth="1"/>
    <col min="2" max="2" width="14" customWidth="1"/>
    <col min="3" max="3" width="52" customWidth="1"/>
    <col min="4" max="4" width="28" customWidth="1"/>
  </cols>
  <sheetData>
    <row r="1">${regrasHeaders
      .map((h, i) => `<c r="${letraColunaExcel(i)}1" t="s"><v>${addStr(h)}</v></c>`)
      .join('')}</row>
    ${regrasRows.join('')}
  </sheetData>
  <sheetProtection sheet="1" objects="1" scenarios="1" selectLockedCells="1" selectUnlockedCells="0" formatCells="1" formatColumns="1" formatRows="1" insertColumns="1" insertRows="1" insertHyperlinks="1" deleteColumns="1" deleteRows="1" sort="1" autoFilter="1" pivotTables="1"/>
</worksheet>`

  let maxCidadesPorUf = 0
  for (const uf of ufsOrdenadas) {
    const qtd = (cidadesPorUf.get(uf) || []).length
    if (qtd > maxCidadesPorUf) maxCidadesPorUf = qtd
  }

  const linhasMunicipiosUf = []
  linhasMunicipiosUf.push(
    `<row r="1">${ufsOrdenadas
      .map((uf, colIdx) => `<c r="${letraColunaExcel(colIdx)}1" t="s"><v>${addStr(uf)}</v></c>`)
      .join('')}</row>`
  )

  for (let r = 0; r < maxCidadesPorUf; r++) {
    const rowNum = r + 2
    const celulasLinha = []
    for (let c = 0; c < ufsOrdenadas.length; c++) {
      const uf = ufsOrdenadas[c]
      const listaCid = cidadesPorUf.get(uf) || []
      if (r < listaCid.length) {
        const ref = `${letraColunaExcel(c)}${rowNum}`
        celulasLinha.push(`<c r="${ref}" t="s"><v>${addStr(listaCid[r])}</v></c>`)
      }
    }
    if (celulasLinha.length > 0) {
      linhasMunicipiosUf.push(`<row r="${rowNum}">${celulasLinha.join('')}</row>`)
    }
  }

  const sheet3Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView showGridLines="1" workbookViewId="0"/>
  </sheetViews>
  <sheetData>
    ${linhasMunicipiosUf.join('')}
  </sheetData>
  <sheetProtection sheet="1" objects="1" scenarios="1" selectLockedCells="1" selectUnlockedCells="0" formatCells="1" formatColumns="1" formatRows="1" insertColumns="1" insertRows="1" insertHyperlinks="1" deleteColumns="1" deleteRows="1" sort="1" autoFilter="1" pivotTables="1"/>
</worksheet>`

  const definedNamesXml =
    maxCidadesPorUf > 0
      ? `<definedNames>${ufsOrdenadas
          .map((uf, colIdx) => {
            const listaCid = cidadesPorUf.get(uf) || []
            if (listaCid.length === 0) return ''
            const colLetra = letraColunaExcel(colIdx)
            const ultimaLinha = listaCid.length + 1
            return `<definedName name="UF_${escaparXml(uf)}">Municipios_Por_UF!$${colLetra}$2:$${colLetra}$${ultimaLinha}</definedName>`
          })
          .filter(Boolean)
          .join('')}</definedNames>`
      : ''

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
  ${sharedStrings.map((s) => `<si><t xml:space="preserve">${escaparXml(s)}</t></si>`).join('')}
</sst>`

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Dados_Importacao" sheetId="1" r:id="rId1"/>
    <sheet name="Regras_e_Restricoes" sheetId="2" r:id="rId2"/>
    <sheet name="Municipios_Por_UF" sheetId="3" r:id="rId3"/>
  </sheets>
  ${definedNamesXml}
</workbook>`

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`

  return criarZipStore([
    { nome: '[Content_Types].xml', dados: contentTypesXml },
    { nome: '_rels/.rels', dados: rootRelsXml },
    { nome: 'xl/workbook.xml', dados: workbookXml },
    { nome: 'xl/_rels/workbook.xml.rels', dados: workbookRelsXml },
    { nome: 'xl/worksheets/sheet1.xml', dados: sheet1Xml },
    { nome: 'xl/worksheets/sheet2.xml', dados: sheet2Xml },
    { nome: 'xl/worksheets/sheet3.xml', dados: sheet3Xml },
    { nome: 'xl/sharedStrings.xml', dados: sharedStringsXml },
  ])
}

const ESPECIFICACOES_ESCOPO = {
  frota: {
    titulo: 'Modelo de Importação em Massa — Frota (Viaturas)',
    tabelaAuditoria: 'viaturas',
    colunas: [
      { campo: 'prefixo', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Ex: USB 01 ou USA 02 (MAIÚSCULAS).' },
      { campo: 'placa', obrigatorio: false, tipoDado: 'texto', restricao: 'Opcional (sem placa para aeronaves/embarcações). Ex: ABC1D23.' },
      { campo: 'tipo', obrigatorio: true, tipoDado: 'texto', restricao: `Valores permitidos: ${TIPOS_VIATURA_VALIDOS.join(', ')}.` },
      { campo: 'status', obrigatorio: false, tipoDado: 'texto', restricao: `Padrão DISPONIVEL. Permitidos: ${STATUS_VIATURA_VALIDOS.join(', ')}.` },
      { campo: 'estado', obrigatorio: true, tipoDado: 'texto', restricao: 'UF de 2 letras maiúsculas (ex: PR).' },
      { campo: 'cidade', obrigatorio: true, tipoDado: 'texto', restricao: 'Município/base obrigatório (ex: UMUARAMA).' },
      { campo: 'km_atual', obrigatorio: false, tipoDado: 'numero', restricao: 'Número inteiro >= 0 (apenas dígitos).' },
      { campo: 'possui_app', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
      { campo: 'compartilhado_pool', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. SIM ou NÃO.' },
      { campo: 'recurso_externo', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. SIM ou NÃO (não pode ser SIM junto com compartilhado_pool=SIM).' },
      { campo: 'ativo', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
    ],
    exemplo: {
      prefixo: 'USB 10',
      placa: 'ABC1D23',
      tipo: 'USB',
      status: 'DISPONIVEL',
      estado: 'PR',
      cidade: 'UMUARAMA',
      km_atual: 45200,
      possui_app: 'SIM',
      compartilhado_pool: 'NÃO',
      recurso_externo: 'NÃO',
      ativo: 'SIM',
    },
    validacoes: [
      { tipo: 'lista', campo: 'tipo', opcoes: TIPOS_VIATURA_VALIDOS, mensagemErro: 'Tipo de viatura inválido.' },
      { tipo: 'lista', campo: 'status', opcoes: STATUS_VIATURA_VALIDOS, mensagemErro: 'Status de viatura inválido.' },
      { tipo: 'lista', campo: 'estado', opcoes: UFS_BRASIL, mensagemErro: 'UF inválida.' },
      { tipo: 'inteiro', campo: 'km_atual', min: 0, max: 9999999, mensagemErro: 'KM atual deve ser um número inteiro não negativo.' },
      { tipo: 'lista', campo: 'possui_app', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
      { tipo: 'lista', campo: 'compartilhado_pool', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
      { tipo: 'lista', campo: 'recurso_externo', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
      { tipo: 'lista', campo: 'ativo', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
    ],
  },
  bases: {
    titulo: 'Modelo de Importação em Massa — Bases Operacionais',
    tabelaAuditoria: 'bases_operacionais',
    colunas: [
      { campo: 'nome', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Nome da base operacional (ex: BASE CENTRAL UMUARAMA).' },
      { campo: 'uf', obrigatorio: true, tipoDado: 'texto', restricao: 'UF de 2 letras maiúsculas (ex: PR).' },
      { campo: 'cidade', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Município da base (ex: UMUARAMA).' },
      { campo: 'central_regulacao', obrigatorio: false, tipoDado: 'texto', restricao: 'Central de regulação vinculada (opcional).' },
      { campo: 'sede', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Identificação de sede (ex: SEDE REGIONAL).' },
      { campo: 'cep', obrigatorio: false, tipoDado: 'texto', restricao: 'CEP com 8 dígitos (ex: 87501000).' },
      { campo: 'logradouro', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Rua/avenida (ex: AV PARANA).' },
      { campo: 'numero', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Número do endereço (ex: 1500).' },
      { campo: 'bairro', obrigatorio: false, tipoDado: 'texto', restricao: 'Bairro (opcional).' },
      { campo: 'latitude', obrigatorio: false, tipoDado: 'numero', restricao: 'Número decimal entre -90 e 90 (ponto decimal, ex: -23.7661).' },
      { campo: 'longitude', obrigatorio: false, tipoDado: 'numero', restricao: 'Número decimal entre -180 e 180 (ponto decimal, ex: -53.3250).' },
      { campo: 'ativa', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
    ],
    exemplo: {
      nome: 'BASE NOROESTE 01',
      uf: 'PR',
      cidade: 'UMUARAMA',
      central_regulacao: 'NRU NOROESTE',
      sede: 'SEDE REGIONAL',
      cep: '87501000',
      logradouro: 'AV PARANA',
      numero: '1500',
      bairro: 'CENTRO',
      latitude: -23.7661,
      longitude: -53.325,
      ativa: 'SIM',
    },
    validacoes: [
      { tipo: 'lista', campo: 'uf', opcoes: UFS_BRASIL, mensagemErro: 'UF inválida.' },
      { tipo: 'decimal', campo: 'latitude', min: -90, max: 90, mensagemErro: 'Latitude deve estar entre -90 e 90.' },
      { tipo: 'decimal', campo: 'longitude', min: -180, max: 180, mensagemErro: 'Longitude deve estar entre -180 e 180.' },
      { tipo: 'lista', campo: 'ativa', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
    ],
  },
  regionais: {
    titulo: 'Modelo de Importação em Massa — Regionais de Saúde',
    tabelaAuditoria: 'regionais_saude',
    colunas: [
      { campo: 'uf', obrigatorio: true, tipoDado: 'texto', restricao: 'UF de 2 letras maiúsculas (ex: PR).' },
      { campo: 'codigo', obrigatorio: false, tipoDado: 'texto', restricao: 'Código curto da regional (ex: 12A RS).' },
      { campo: 'nome', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Nome da regional de saúde.' },
      { campo: 'municipio_sede', obrigatorio: false, tipoDado: 'texto', restricao: 'Município sede (opcional).' },
      { campo: 'municipios', obrigatorio: false, tipoDado: 'texto', restricao: 'Municípios separados por vírgula ou ponto e vírgula, sem duplicar na mesma UF.' },
      { campo: 'ativa', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
    ],
    exemplo: {
      uf: 'PR',
      codigo: '12ª RS',
      nome: '12ª REGIONAL DE SAÚDE — UMUARAMA',
      municipio_sede: 'UMUARAMA',
      municipios: 'UMUARAMA, CRUZEIRO DO OESTE, MARIA HELENA',
      ativa: 'SIM',
    },
    validacoes: [
      { tipo: 'lista', campo: 'uf', opcoes: UFS_BRASIL, mensagemErro: 'UF inválida.' },
      { tipo: 'lista', campo: 'ativa', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
    ],
  },
  instituicoes: {
    titulo: 'Modelo de Importação em Massa — Instituições',
    tabelaAuditoria: 'instituicoes',
    colunas: [
      { campo: 'nome', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Nome completo da instituição/consórcio.' },
      { campo: 'sigla', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Sigla curta (ex: CIUENP).' },
      { campo: 'uf', obrigatorio: true, tipoDado: 'texto', restricao: 'UF de 2 letras maiúsculas (ex: PR).' },
      { campo: 'municipio', obrigatorio: false, tipoDado: 'texto', restricao: 'Município principal (ex: UMUARAMA).' },
      { campo: 'ativa', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
      { campo: 'limite_viaturas', obrigatorio: false, tipoDado: 'numero', restricao: 'Número inteiro >= 1 (vazio = sem limite específico).' },
      { campo: 'limite_usuarios', obrigatorio: false, tipoDado: 'numero', restricao: 'Número inteiro >= 1 (vazio = sem limite específico).' },
      { campo: 'routing_enabled', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
      { campo: 'routing_mode', obrigatorio: false, tipoDado: 'texto', restricao: `Permitidos: ${ROUTING_MODES_VALIDOS.join(', ')}.` },
      { campo: 'routing_url', obrigatorio: false, tipoDado: 'texto', restricao: 'URL http(s) quando aplicável (opcional).' },
      { campo: 'routing_timeout_ms', obrigatorio: false, tipoDado: 'numero', restricao: 'Inteiro entre 500 e 60000 ms (padrão 8000).' },
      { campo: 'observacoes_plataforma', obrigatorio: false, tipoDado: 'texto', restricao: 'Observações internas (opcional).' },
    ],
    exemplo: {
      nome: 'CONSÓRCIO INTERMUNICIPAL DE URGÊNCIA E EMERGÊNCIA DO NOROESTE DO PARANÁ',
      sigla: 'CIUENP',
      uf: 'PR',
      municipio: 'UMUARAMA',
      ativa: 'SIM',
      limite_viaturas: 30,
      limite_usuarios: 120,
      routing_enabled: 'SIM',
      routing_mode: 'OSRM_DEFAULT',
      routing_url: '',
      routing_timeout_ms: 8000,
      observacoes_plataforma: 'UNIDADE OPERACIONAL',
    },
    validacoes: [
      { tipo: 'lista', campo: 'uf', opcoes: UFS_BRASIL, mensagemErro: 'UF inválida.' },
      { tipo: 'lista', campo: 'ativa', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
      { tipo: 'inteiro', campo: 'limite_viaturas', min: 1, max: 100000, mensagemErro: 'Limite de viaturas deve ser >= 1.' },
      { tipo: 'inteiro', campo: 'limite_usuarios', min: 1, max: 100000, mensagemErro: 'Limite de usuários deve ser >= 1.' },
      { tipo: 'lista', campo: 'routing_enabled', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
      { tipo: 'lista', campo: 'routing_mode', opcoes: ROUTING_MODES_VALIDOS, mensagemErro: 'Modo de roteamento inválido.' },
      { tipo: 'inteiro', campo: 'routing_timeout_ms', min: 500, max: 60000, mensagemErro: 'Timeout deve estar entre 500 e 60000 ms.' },
    ],
  },
  gestor: {
    titulo: 'Modelo de Importação em Massa — Equipe / Perfis Operacionais',
    tabelaAuditoria: 'perfis',
    colunas: [
      { campo: 'nome_completo', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Nome completo do integrante (MAIÚSCULAS).' },
      { campo: 'cargo', obrigatorio: true, tipoDado: 'texto', restricao: `Permitidos: ${CARGOS_PERFIL_VALIDOS.join(', ')}. MEDICO REGULADOR exige crm_numero+crm_uf; TARM aceita coren_numero+coren_uf opcional.` },
      { campo: 'funcao_vtr', obrigatorio: false, tipoDado: 'texto', restricao: 'Função na VTR (MEDICO exige crm_numero+crm_uf; ENFERMEIRO e TECNICO exigem coren_numero+coren_uf).' },
      { campo: 'crm_numero', obrigatorio: false, tipoDado: 'texto', restricao: 'Obrigatório quando cargo=MEDICO REGULADOR ou funcao_vtr=MEDICO.' },
      { campo: 'crm_uf', obrigatorio: false, tipoDado: 'texto', restricao: 'UF de 2 letras. Obrigatório quando cargo=MEDICO REGULADOR ou funcao_vtr=MEDICO.' },
      { campo: 'coren_numero', obrigatorio: false, tipoDado: 'texto', restricao: 'Obrigatório quando funcao_vtr=ENFERMEIRO ou TECNICO; opcional para cargo=TARM.' },
      { campo: 'coren_uf', obrigatorio: false, tipoDado: 'texto', restricao: 'UF de 2 letras. Obrigatório quando funcao_vtr=ENFERMEIRO ou TECNICO; opcional para cargo=TARM.' },
      { campo: 'matricula', obrigatorio: true, tipoDado: 'texto', restricao: 'Obrigatório. Mínimo 5 caracteres (completa com 0 à esquerda se menor; senha inicial @ + 5 dígitos).' },
      { campo: 'cpf', obrigatorio: false, tipoDado: 'texto', restricao: 'CPF com 11 dígitos numéricos (opcional).' },
      { campo: 'email', obrigatorio: false, tipoDado: 'texto', restricao: 'E-mail válido (opcional).' },
      { campo: 'base', obrigatorio: false, tipoDado: 'texto', restricao: 'Base operacional (opcional).' },
      { campo: 'municipio_lotacao', obrigatorio: false, tipoDado: 'texto', restricao: 'Município de lotação (opcional).' },
      { campo: 'ativo', obrigatorio: false, tipoDado: 'texto', restricao: 'SIM ou NÃO (padrão SIM).' },
    ],
    exemplo: {
      nome_completo: 'JOÃO DA SILVA',
      cargo: 'CONDUTOR',
      funcao_vtr: 'CONDUTOR',
      crm_numero: '',
      crm_uf: '',
      coren_numero: '',
      coren_uf: '',
      matricula: '10452',
      cpf: '',
      email: '',
      base: 'BASE CENTRAL',
      municipio_lotacao: 'UMUARAMA',
      ativo: 'SIM',
    },
    validacoes: [
      { tipo: 'lista', campo: 'cargo', opcoes: CARGOS_PERFIL_VALIDOS, mensagemErro: 'Cargo inválido.' },
      { tipo: 'lista', campo: 'crm_uf', opcoes: UFS_BRASIL, mensagemErro: 'UF do CRM inválida.' },
      { tipo: 'lista', campo: 'coren_uf', opcoes: UFS_BRASIL, mensagemErro: 'UF do COREN inválida.' },
      { tipo: 'lista', campo: 'ativo', opcoes: ['SIM', 'NÃO'], mensagemErro: 'Informe SIM ou NÃO.' },
    ],
  },
}

export function obterEspecificacaoImportacao(escopo) {
  const chave = String(escopo || '').trim().toLowerCase()
  if (chave === 'auditoria' || chave === 'perfil') {
    throw new Error(`Importação em massa não permitida para o escopo "${chave}".`)
  }
  const spec = ESPECIFICACOES_ESCOPO[chave]
  if (!spec) {
    throw new Error(`Escopo de importação desconhecido: "${chave}".`)
  }
  return { chave, ...spec }
}

export async function baixarModeloXlsxImportacao({ escopo, perfil = null }) {
  const spec = obterEspecificacaoImportacao(escopo)
  const bytesXlsx = montarSheetXml({
    colunas: spec.colunas,
    exemploRow: spec.exemplo,
    validacoes: spec.validacoes,
  })

  const blob = new Blob([bytesXlsx], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `modelo-importacao-${spec.chave}-${Date.now()}.xlsx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)

  if (perfil) {
    await registrarAuditoria({
      perfil,
      tabela: spec.tabelaAuditoria,
      registroId: null,
      acao: 'BAIXAR_MODELO_XLSX',
      campo: 'PLANILHA_MODELO',
      valorAnterior: null,
      valorNovo: `Escopo: ${spec.chave}`,
      origem: 'PAINEL_WEB',
    })
  }
}

function parseBooleanoEstrito(val, padrao = true) {
  const s = String(val ?? '').trim().toUpperCase()
  if (!s) return { ok: true, valor: padrao }
  if (['SIM', 'S', 'TRUE', '1', 'ATIVO', 'ATIVA'].includes(s)) return { ok: true, valor: true }
  if (['NAO', 'NÃO', 'N', 'FALSE', '0', 'INATIVO', 'INATIVA'].includes(s)) return { ok: true, valor: false }
  return { ok: false, valor: padrao }
}

function parseBooleanoObrigatorio(val) {
  const s = String(val ?? '').trim().toUpperCase()
  if (!s) return { ok: false, valor: false }
  if (['SIM', 'S', 'TRUE', '1', 'ATIVO', 'ATIVA'].includes(s)) return { ok: true, valor: true }
  if (['NAO', 'NÃO', 'N', 'FALSE', '0', 'INATIVO', 'INATIVA'].includes(s)) return { ok: true, valor: false }
  return { ok: false, valor: false }
}

function normalizarMatriculaMin5(rawMatricula) {
  const limpa = String(rawMatricula ?? '').trim().toUpperCase()
  if (!limpa) return ''
  return limpa.padStart(5, '0')
}

export async function lerEValidarArquivoXlsxMassa({ escopo, arquivo }) {
  const spec = obterEspecificacaoImportacao(escopo)
  if (!arquivo) {
    throw new Error('Nenhum arquivo .xlsx selecionado.')
  }

  const buffer = await arquivo.arrayBuffer()
  const arquivosZip = await extrairArquivosZip(buffer)

  const sharedStringsXml = arquivosZip.get('xl/sharedStrings.xml') || ''
  const sharedStrings = []
  if (sharedStringsXml) {
    const siMatches = sharedStringsXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/gi) || []
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/gi) || []
      sharedStrings.push(tMatches.map((m) => decodificarEntidadesXml(m.replace(/<\/?t\b[^>]*>/gi, ''))).join(''))
    }
  }

  const sheet1Xml = arquivosZip.get('xl/worksheets/sheet1.xml')
  if (!sheet1Xml) {
    throw new Error('Aba principal (sheet1.xml) não encontrada no arquivo .xlsx.')
  }

  const linhasBrutas = parsearLinhasPlanilhaXlsx(sheet1Xml, sharedStrings)
  if (linhasBrutas.length < 2) {
    throw new Error('A planilha não contém linhas de dados além do cabeçalho.')
  }

  const cabecalhoRow = linhasBrutas[0].valores.map((v) => String(v ?? '').trim().toLowerCase())
  const mapaColIdx = new Map()
  cabecalhoRow.forEach((nomeCol, idx) => {
    if (nomeCol) mapaColIdx.set(nomeCol, idx)
  })

  for (const col of spec.colunas) {
    if (col.obrigatorio && !mapaColIdx.has(col.campo.toLowerCase())) {
      throw new Error(`Coluna obrigatória ausente no cabeçalho: "${col.campo}".`)
    }
  }

  const validas = []
  const erros = []

  for (let i = 1; i < linhasBrutas.length; i++) {
    const row = linhasBrutas[i]
    const getVal = (campo) => {
      const idx = mapaColIdx.get(String(campo).toLowerCase())
      if (idx === undefined) return ''
      return String(row.valores[idx] ?? '').trim()
    }

    const todosVazios = spec.colunas.every((col) => !getVal(col.campo))
    if (todosVazios) continue

    const errosLinha = []
    const registro = {}

    if (spec.chave === 'frota') {
      const prefixo = getVal('prefixo').toUpperCase()
      const placa = getVal('placa').toUpperCase().replace(/[^A-Z0-9]/g, '')
      const tipo = getVal('tipo').toUpperCase()
      const status = (getVal('status') || 'DISPONIVEL').toUpperCase()
      const estado = getVal('estado').toUpperCase()
      const cidade = getVal('cidade').toUpperCase()
      const kmRaw = getVal('km_atual')

      if (!prefixo || prefixo.length < 2) errosLinha.push('prefixo obrigatório')
      if (!tipo) errosLinha.push('tipo obrigatório')
      if (!UFS_BRASIL.includes(estado)) errosLinha.push(`estado/UF inválido (${estado || 'vazio'})`)
      if (!cidade) errosLinha.push('cidade obrigatória')

      let kmAtual = '0'
      if (kmRaw !== '') {
        const numLimpo = kmRaw.replace(',', '.')
        if (!Number.isNaN(Number(numLimpo)) && Number(numLimpo) >= 0) {
          kmAtual = String(Math.floor(Number(numLimpo)))
        } else {
          errosLinha.push('km_atual deve ser número >= 0')
        }
      }

      const bApp = parseBooleanoEstrito(getVal('possui_app'), true)
      const bPool = parseBooleanoObrigatorio(getVal('compartilhado_pool'))
      const bExt = parseBooleanoObrigatorio(getVal('recurso_externo'))
      const bAtivo = parseBooleanoEstrito(getVal('ativo'), true)

      if (!bApp.ok) errosLinha.push('possui_app deve ser SIM ou NÃO')
      if (!bPool.ok) errosLinha.push('compartilhado_pool é obrigatório e deve ser SIM ou NÃO')
      if (!bExt.ok) errosLinha.push('recurso_externo é obrigatório e deve ser SIM ou NÃO')
      if (!bAtivo.ok) errosLinha.push('ativo deve ser SIM ou NÃO')
      if (bExt.valor && bPool.valor) {
        errosLinha.push('recurso_externo=SIM não pode ser combinado com compartilhado_pool=SIM')
      }

      Object.assign(registro, {
        prefixo,
        placa: placa || null,
        tipo,
        status,
        estado,
        cidade,
        base_uf: estado,
        base_cidade: cidade,
        km_atual: kmAtual,
        possui_app: bApp.valor,
        compartilhado_pool: bPool.valor,
        recurso_externo: bExt.valor,
        ativo: bAtivo.valor,
        ativa: bAtivo.valor,
      })
    } else if (spec.chave === 'bases') {
      const nome = getVal('nome').toUpperCase()
      const uf = getVal('uf').toUpperCase()
      const cidade = getVal('cidade').toUpperCase()
      const sede = getVal('sede').toUpperCase()
      const logradouro = getVal('logradouro').toUpperCase()
      const numero = getVal('numero').toUpperCase()
      const cepLimpo = getVal('cep').replace(/\D/g, '')
      const latRaw = getVal('latitude').replace(',', '.')
      const lngRaw = getVal('longitude').replace(',', '.')
      const bAtiva = parseBooleanoEstrito(getVal('ativa'), true)

      if (!nome) errosLinha.push('nome obrigatório')
      if (!UFS_BRASIL.includes(uf)) errosLinha.push(`uf inválida (${uf || 'vazio'})`)
      if (!cidade) errosLinha.push('cidade obrigatória')
      if (!sede) errosLinha.push('sede obrigatória')
      if (!logradouro) errosLinha.push('logradouro obrigatório')
      if (!numero) errosLinha.push('numero obrigatório')
      if (!bAtiva.ok) errosLinha.push('ativa deve ser SIM ou NÃO')

      let latitude = null
      if (latRaw !== '') {
        const latNum = Number(latRaw)
        if (!Number.isNaN(latNum) && latNum >= -90 && latNum <= 90) {
          latitude = latNum
        } else {
          errosLinha.push('latitude deve ser número entre -90 e 90')
        }
      }

      let longitude = null
      if (lngRaw !== '') {
        const lngNum = Number(lngRaw)
        if (!Number.isNaN(lngNum) && lngNum >= -180 && lngNum <= 180) {
          longitude = lngNum
        } else {
          errosLinha.push('longitude deve ser número entre -180 e 180')
        }
      }

      Object.assign(registro, {
        nome,
        uf,
        cidade,
        central_regulacao: getVal('central_regulacao').toUpperCase() || null,
        sede,
        cep: cepLimpo || null,
        logradouro,
        numero,
        bairro: getVal('bairro').toUpperCase() || null,
        latitude,
        longitude,
        ativa: bAtiva.valor,
      })
    } else if (spec.chave === 'regionais') {
      const uf = getVal('uf').toUpperCase()
      const nome = getVal('nome').toUpperCase()
      const bAtiva = parseBooleanoEstrito(getVal('ativa'), true)
      const municipiosLista = Array.from(
        new Set(
          getVal('municipios')
            .split(/[,;|\n]+/)
            .map((m) => m.trim().toUpperCase())
            .filter(Boolean)
        )
      )

      if (!UFS_BRASIL.includes(uf)) errosLinha.push(`uf inválida (${uf || 'vazio'})`)
      if (!nome) errosLinha.push('nome obrigatório')
      if (!bAtiva.ok) errosLinha.push('ativa deve ser SIM ou NÃO')

      Object.assign(registro, {
        uf,
        codigo: getVal('codigo').toUpperCase() || null,
        nome,
        municipio_sede: getVal('municipio_sede').toUpperCase() || null,
        municipios: municipiosLista,
        ativa: bAtiva.valor,
      })
    } else if (spec.chave === 'instituicoes') {
      const nome = getVal('nome').toUpperCase()
      const sigla = getVal('sigla').toUpperCase()
      const uf = getVal('uf').toUpperCase()
      const bAtiva = parseBooleanoEstrito(getVal('ativa'), true)
      const bRouting = parseBooleanoEstrito(getVal('routing_enabled'), true)
      const routingMode = (getVal('routing_mode') || 'OSRM_DEFAULT').toUpperCase()

      if (!nome) errosLinha.push('nome obrigatório')
      if (!sigla) errosLinha.push('sigla obrigatória')
      if (!UFS_BRASIL.includes(uf)) errosLinha.push(`uf inválida (${uf || 'vazio'})`)
      if (!bAtiva.ok) errosLinha.push('ativa deve ser SIM ou NÃO')
      if (!bRouting.ok) errosLinha.push('routing_enabled deve ser SIM ou NÃO')

      const limVtrRaw = getVal('limite_viaturas')
      let limiteViaturas = null
      if (limVtrRaw !== '') {
        const n = Number(limVtrRaw)
        if (!Number.isNaN(n) && n >= 1) limiteViaturas = Math.floor(n)
        else errosLinha.push('limite_viaturas deve ser número >= 1')
      }

      const limUsrRaw = getVal('limite_usuarios')
      let limiteUsuarios = null
      if (limUsrRaw !== '') {
        const n = Number(limUsrRaw)
        if (!Number.isNaN(n) && n >= 1) limiteUsuarios = Math.floor(n)
        else errosLinha.push('limite_usuarios deve ser número >= 1')
      }

      const timeoutRaw = getVal('routing_timeout_ms')
      let routingTimeoutMs = 8000
      if (timeoutRaw !== '') {
        const n = Number(timeoutRaw)
        if (!Number.isNaN(n) && n >= 500 && n <= 60000) {
          routingTimeoutMs = Math.floor(n)
        } else {
          errosLinha.push('routing_timeout_ms deve ser entre 500 e 60000')
        }
      }

      Object.assign(registro, {
        nome,
        sigla,
        uf,
        municipio: getVal('municipio').toUpperCase() || null,
        ativa: bAtiva.valor,
        limite_viaturas: limiteViaturas,
        limite_usuarios: limiteUsuarios,
        routing_enabled: bRouting.valor,
        routing_mode: routingMode,
        routing_url: getVal('routing_url') || null,
        routing_timeout_ms: routingTimeoutMs,
        observacoes_plataforma: getVal('observacoes_plataforma').toUpperCase() || null,
      })
    } else if (spec.chave === 'gestor') {
      const nomeCompleto = getVal('nome_completo').toUpperCase()
      const cargo = getVal('cargo').toUpperCase()
      const funcaoVtr = getVal('funcao_vtr').toUpperCase()
      const crmNumero = getVal('crm_numero').toUpperCase()
      const crmUf = getVal('crm_uf').toUpperCase()
      const corenNumero = getVal('coren_numero').toUpperCase()
      const corenUf = getVal('coren_uf').toUpperCase()
      const matricula = normalizarMatriculaMin5(getVal('matricula'))
      const cpfLimpo = getVal('cpf').replace(/\D/g, '')
      const bAtivo = parseBooleanoEstrito(getVal('ativo'), true)

      const exigeCrm = cargo === 'MEDICO REGULADOR' || funcaoVtr === 'MEDICO'
      const exigeCoren = funcaoVtr === 'ENFERMEIRO' || funcaoVtr === 'TECNICO'
      const pedeCorenOpcional = !exigeCoren && cargo === 'TARM'

      if (!nomeCompleto) errosLinha.push('nome_completo obrigatório')
      if (!cargo) errosLinha.push('cargo obrigatório')
      if (!matricula) errosLinha.push('matricula obrigatória')
      if (!bAtivo.ok) errosLinha.push('ativo deve ser SIM ou NÃO')

      if (exigeCrm) {
        if (!crmNumero) errosLinha.push('crm_numero obrigatório para este perfil/função')
        if (!crmUf) errosLinha.push('crm_uf obrigatório para este perfil/função')
      }
      if (crmUf && !UFS_BRASIL.includes(crmUf)) {
        errosLinha.push(`crm_uf inválido (${crmUf})`)
      }

      if (exigeCoren) {
        if (!corenNumero) errosLinha.push('coren_numero obrigatório para este perfil/função')
        if (!corenUf) errosLinha.push('coren_uf obrigatório para este perfil/função')
      }
      if ((exigeCoren || pedeCorenOpcional) && corenUf && !UFS_BRASIL.includes(corenUf)) {
        errosLinha.push(`coren_uf inválido (${corenUf})`)
      }

      Object.assign(registro, {
        nome_completo: nomeCompleto,
        cargo,
        funcao_vtr: funcaoVtr || null,
        crm_numero: exigeCrm ? crmNumero || null : null,
        crm_uf: exigeCrm ? crmUf || null : null,
        coren_numero: exigeCoren || pedeCorenOpcional ? corenNumero || null : null,
        coren_uf: exigeCoren || pedeCorenOpcional ? corenUf || null : null,
        matricula: matricula || null,
        cpf: cpfLimpo || null,
        email: getVal('email').toLowerCase() || null,
        base: getVal('base').toUpperCase() || null,
        municipio_lotacao: getVal('municipio_lotacao').toUpperCase() || null,
        ativo: bAtivo.valor,
      })
    }

    if (errosLinha.length > 0) {
      erros.push({
        linha: row.numeroLinha,
        motivos: errosLinha,
      })
    } else {
      validas.push({
        linha: row.numeroLinha,
        dados: registro,
      })
    }
  }

  return {
    escopo: spec.chave,
    tabelaAuditoria: spec.tabelaAuditoria,
    validas,
    erros,
  }
}
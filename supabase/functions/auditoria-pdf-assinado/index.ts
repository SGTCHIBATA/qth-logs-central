// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { PDFDocument, StandardFonts, rgb, degrees } from 'https://esm.sh/pdf-lib@1.17.1'

declare const Deno: {
  env: {
    get(key: string): string | undefined
  }
  serve(handler: (req: Request) => Response | Promise<Response>): void
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Expose-Headers': 'X-Audit-Sha256, X-Audit-Signature, X-Audit-Algo, X-Audit-Code',
}

const CARGOS_AUTORIZADOS = new Set(['COORDENADOR', 'GESTOR'])
const SHA256_REGEX = /^[a-f0-9]{64}$/

function sanitizarTextoPdf(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function quebrarLinhas(texto: string, maxChars = 98): string[] {
  const limpo = sanitizarTextoPdf(texto)
  if (!limpo) return ['']
  const palavras = limpo.split(' ')
  const linhas: string[] = []
  let atual = ''

  for (const palavra of palavras) {
    if (!atual) {
      atual = palavra
    } else if (atual.length + 1 + palavra.length <= maxChars) {
      atual += ` ${palavra}`
    } else {
      linhas.push(atual)
      atual = palavra
    }
  }
  if (atual) linhas.push(atual)
  return linhas
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function pemParaArrayBuffer(pem: string): ArrayBuffer {
  const normalizado = pem.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
  const base64Limpo = normalizado
    .replace(/-----BEGIN [A-Z0-9 -]+-----/g, '')
    .replace(/-----END [A-Z0-9 -]+-----/g, '')
    .replace(/[^A-Za-z0-9+/=]/g, '')

  if (!base64Limpo || base64Limpo.length < 40) {
    throw new Error('Chave privada PEM invalida ou vazia.')
  }

  const bin = atob(base64Limpo)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes.buffer
}

function paraUint8Array(dados: Uint8Array): Uint8Array {
  const copia = new Uint8Array(dados.byteLength)
  copia.set(dados)
  return copia
}

async function calcularSha256Hex(dados: Uint8Array): Promise<string> {
  const bytesSeguros = paraUint8Array(dados)
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytesSeguros)
  return toHex(hashBuffer)
}

async function assinarBytes(dados: Uint8Array): Promise<{ assinaturaHex: string; algoritmo: string }> {
  const bytesSeguros = paraUint8Array(dados)
  const privateKeyPem = Deno.env.get('AUDITORIA_SIGNING_PRIVATE_KEY_PEM')?.trim()
  if (privateKeyPem) {
    try {
      const keyData = pemParaArrayBuffer(privateKeyPem)
      const cryptoKey = await crypto.subtle.importKey(
        'pkcs8',
        keyData,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign']
      )
      const sigBuffer = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        cryptoKey,
        bytesSeguros
      )
      return {
        assinaturaHex: toHex(sigBuffer),
        algoritmo: 'ECDSA-P256-SHA256',
      }
    } catch {
      // Fallback para HMAC-SHA256 se a chave PKCS#8 estiver mal formatada no ambiente
    }
  }

  const secret =
    Deno.env.get('AUDITORIA_SIGNING_SECRET')?.trim() ||
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() ||
    'QTH-LOGS-AUDIT-FALLBACK'

  const enc = new TextEncoder()
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sigBuffer = await crypto.subtle.sign('HMAC', hmacKey, bytesSeguros)
  return {
    assinaturaHex: toHex(sigBuffer),
    algoritmo: 'HMAC-SHA256',
  }
}

function formatarDataHoraBr(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {}

    // Consulta publica minima de integridade por hash SHA-256 (sem vazar dados internos)
    if (body?.acao === 'VERIFICAR_HASH') {
      const hashBusca = String(body?.sha256 || '').trim().toLowerCase()
      if (!SHA256_REGEX.test(hashBusca)) {
        return new Response(JSON.stringify({ erro: 'Formato de SHA-256 invalido.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      const adminClientPublico = createClient(supabaseUrl, supabaseServiceKey)
      const { data: registro } = await adminClientPublico
        .from('audit_logs')
        .select('criado_em, detalhes')
        .eq('tabela_afetada', 'auditoria_pdf_assinado')
        .contains('detalhes', { sha256_final: hashBusca })
        .order('criado_em', { ascending: false })
        .limit(1)
        .maybeSingle()

      return new Response(
        JSON.stringify({
          autentico: Boolean(registro),
          sha256: hashBusca,
          codigo_verificacao: registro?.detalhes?.codigo_verificacao || null,
          emitido_em: registro?.detalhes?.emitido_em || registro?.criado_em || null,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ erro: 'Token de autenticacao ausente.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser()

    if (userError || !user) {
      return new Response(JSON.stringify({ erro: 'Sessao invalida ou expirada.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey)

    const { data: perfil, error: perfilError } = await adminClient
      .from('perfis')
      .select('id, nome_completo, matricula, cargo, email, base, municipio_lotacao, instituicao_id, ativo')
      .eq('id', user.id)
      .single()

    if (perfilError || !perfil || perfil.ativo === false) {
      return new Response(JSON.stringify({ erro: 'Perfil inativo ou nao encontrado.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const cargo = String(perfil.cargo || '').trim().toUpperCase()
    if (!CARGOS_AUTORIZADOS.has(cargo)) {
      return new Response(
        JSON.stringify({ erro: 'Acesso negado: exclusivo para COORDENADOR ou GESTOR.' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    const filtrosResumo = sanitizarTextoPdf(body?.filtrosResumo || 'TODAS AS OCORRENCIAS')
    const ocorrenciaIds: string[] = Array.isArray(body?.ocorrenciaIds)
      ? body.ocorrenciaIds.map((id: unknown) => String(id)).filter(Boolean).slice(0, 300)
      : []
    const ocorrenciaDetalheId = body?.ocorrenciaDetalheId ? String(body.ocorrenciaDetalheId) : null

    let queryOc = adminClient
      .from('ocorrencias')
      .select('*')
      .order('criado_em', { ascending: false })
      .limit(300)

    if (ocorrenciaIds.length > 0) {
      queryOc = queryOc.in('id', ocorrenciaIds)
    }

    const { data: ocorrenciasData, error: ocErr } = await queryOc
    if (ocErr) {
      throw new Error(ocErr.message)
    }

    const ocorrencias: any[] = ocorrenciasData || []
    const idsCarregados: string[] = ocorrencias.map((o: any) => o.id)

    const [empRes, evoRes, remRes, logsRes] =
      idsCarregados.length > 0
        ? await Promise.all([
            adminClient.from('ocorrencia_viaturas').select('*').in('ocorrencia_id', idsCarregados),
            adminClient
              .from('ocorrencia_evolucoes')
              .select('*')
              .in('ocorrencia_id', idsCarregados)
              .order('criado_em', { ascending: true }),
            adminClient
              .from('viatura_remanejamentos')
              .select('*')
              .or(
                `ocorrencia_origem_id.in.(${idsCarregados.join(',')}),ocorrencia_destino_id.in.(${idsCarregados.join(',')})`
              ),
            adminClient
              .from('logs_auditoria')
              .select('*')
              .in('registro_id', idsCarregados)
              .order('criado_em', { ascending: true }),
          ])
        : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }]

    const empenhos: any[] = empRes.data || []
    const evolucoes: any[] = evoRes.data || []
    const remanejamentos: any[] = remRes.data || []
    const logsAuditoria: any[] = logsRes.data || []

    const emitidoEmIso = new Date().toISOString()
    const emitidoEmBr = formatarDataHoraBr(emitidoEmIso)
    const codigoVerificacao = `QTH-AUD-${Date.now().toString(36).toUpperCase()}`

    const auditorNome = sanitizarTextoPdf(perfil.nome_completo || user.email || 'AUDITOR').toUpperCase()
    const auditorMatricula = sanitizarTextoPdf(perfil.matricula || '-')
    const auditorEmail = sanitizarTextoPdf(perfil.email || user.email || '-')

    // Monta payload canonico para hash de integridade dos dados auditados
    const payloadCanonico = JSON.stringify({
      codigoVerificacao,
      emitidoEmIso,
      auditor: { id: perfil.id, nome: auditorNome, cargo, matricula: auditorMatricula, email: auditorEmail },
      filtrosResumo,
      ocorrencias: ocorrencias.map((o: any) => ({
        id: o.id,
        numero_ocorrencia: o.numero_ocorrencia,
        status_ocorrencia: o.status_ocorrencia,
        prioridade: o.prioridade,
        motivo: o.motivo,
        criado_em: o.criado_em,
        atualizado_em: o.atualizado_em,
      })),
    })

    const sha256Dados = await calcularSha256Hex(new TextEncoder().encode(payloadCanonico))

    // Gera PDF A4 em modo paisagem com marca d'agua e selo de integridade
    const pdfDoc = await PDFDocument.create()
    pdfDoc.setTitle(`Auditoria QTH Logs - ${codigoVerificacao}`)
    pdfDoc.setAuthor(`${auditorNome} (${cargo})`)
    pdfDoc.setSubject(`Relatorio Oficial de Auditoria | SHA256 Dados: ${sha256Dados}`)
    pdfDoc.setKeywords(['QTH Logs', 'Auditoria', 'Somente Leitura', codigoVerificacao, sha256Dados])
    pdfDoc.setCreator('QTH Logs Edge Security Signer')
    pdfDoc.setProducer('QTH Logs - Supabase Edge Function')

    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica)
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

    const pageWidth = 841.89
    const pageHeight = 595.28
    const marginX = 34
    const marginTop = 36
    const marginBottom = 46

    function aplicarMarcaDaguaECabecalho(page: any, numeroPagina: number) {
      // Marca d'agua diagonal repetida contra adulteracao visual/impressa
      const wmTexto = `QTH LOGS • AUDITORIA SOMENTE LEITURA • ${codigoVerificacao} • ${auditorNome}`
      for (const yPos of [150, 310, 470]) {
        page.drawText(sanitizarTextoPdf(wmTexto), {
          x: 75,
          y: yPos,
          size: 16,
          font: fontBold,
          color: rgb(0.88, 0.89, 0.91),
          opacity: 0.38,
          rotate: degrees(24),
        })
      }

      // Cabecalho superior
      page.drawText('QTH LOGS - RELATORIO OFICIAL DE AUDITORIA OPERACIONAL (SOMENTE LEITURA)', {
        x: marginX,
        y: pageHeight - marginTop,
        size: 10.5,
        font: fontBold,
        color: rgb(0.91, 0.34, 0.04),
      })

      page.drawText(
        sanitizarTextoPdf(
          `Gerado por: ${auditorNome} | Cargo: ${cargo} | Matricula: ${auditorMatricula} | E-mail: ${auditorEmail}`
        ),
        {
          x: marginX,
          y: pageHeight - marginTop - 13,
          size: 8,
          font: fontRegular,
          color: rgb(0.12, 0.16, 0.23),
        }
      )

      page.drawText(
        sanitizarTextoPdf(
          `Emissao: ${emitidoEmBr} | Codigo: ${codigoVerificacao} | Pagina ${numeroPagina} | Filtros: ${filtrosResumo}`
        ),
        {
          x: marginX,
          y: pageHeight - marginTop - 24,
          size: 7.5,
          font: fontRegular,
          color: rgb(0.28, 0.33, 0.41),
        }
      )

      page.drawLine({
        start: { x: marginX, y: pageHeight - marginTop - 30 },
        end: { x: pageWidth - marginX, y: pageHeight - marginTop - 30 },
        thickness: 1,
        color: rgb(0.91, 0.34, 0.04),
      })

      // Rodape com hash dos dados e instrucao de conferencia
      page.drawLine({
        start: { x: marginX, y: marginBottom - 10 },
        end: { x: pageWidth - marginX, y: marginBottom - 10 },
        thickness: 0.6,
        color: rgb(0.6, 0.65, 0.72),
      })

      page.drawText(
        sanitizarTextoPdf(
          `SHA-256 DADOS: ${sha256Dados} | VERIFICACAO: ${codigoVerificacao}`
        ),
        {
          x: marginX,
          y: marginBottom - 20,
          size: 6.8,
          font: fontBold,
          color: rgb(0.15, 0.2, 0.28),
        }
      )

      page.drawText(
        sanitizarTextoPdf(
          `DOCUMENTO SELADO EM SERVIDOR POR ${auditorNome} (${cargo}) - QUALQUER EDICAO INVALIDA A ASSINATURA DIGITAL`
        ),
        {
          x: marginX,
          y: marginBottom - 30,
          size: 6.6,
          font: fontRegular,
          color: rgb(0.35, 0.4, 0.48),
        }
      )
    }

    let paginaAtual = pdfDoc.addPage([pageWidth, pageHeight])
    let numeroPagina = 1
    aplicarMarcaDaguaECabecalho(paginaAtual, numeroPagina)
    let cursorY = pageHeight - marginTop - 46

    function garantirEspaco(alturaNecessaria: number) {
      if (cursorY - alturaNecessaria < marginBottom + 8) {
        paginaAtual = pdfDoc.addPage([pageWidth, pageHeight])
        numeroPagina += 1
        aplicarMarcaDaguaECabecalho(paginaAtual, numeroPagina)
        cursorY = pageHeight - marginTop - 46
      }
    }

    // Cabecalho da tabela de ocorrencias
    paginaAtual.drawRectangle({
      x: marginX,
      y: cursorY - 14,
      width: pageWidth - marginX * 2,
      height: 16,
      color: rgb(0.94, 0.96, 0.98),
    })

    const cols = [
      { label: 'N OC', x: marginX + 4 },
      { label: 'ABERTURA', x: marginX + 54 },
      { label: 'STATUS', x: marginX + 150 },
      { label: 'PRIOR.', x: marginX + 225 },
      { label: 'MUNICIPIO', x: marginX + 275 },
      { label: 'VIATURAS', x: marginX + 375 },
      { label: 'MOTIVO', x: marginX + 465 },
      { label: 'J / QTA', x: marginX + 705 },
    ]

    for (const col of cols) {
      paginaAtual.drawText(col.label, {
        x: col.x,
        y: cursorY - 10,
        size: 7.5,
        font: fontBold,
        color: rgb(0.1, 0.14, 0.2),
      })
    }
    cursorY -= 20

    for (const oc of ocorrencias) {
      garantirEspaco(16)
      const empsOc = empenhos.filter((e: any) => e.ocorrencia_id === oc.id)
      const prefixos =
        Array.from(
          new Set(empsOc.map((e: any) => sanitizarTextoPdf(e.prefixo)).filter(Boolean))
        ).join(', ') || '-'
      const municipio = sanitizarTextoPdf(
        oc.cidade_urb || oc.rodovia_cidade || oc.origem_cidade || '-'
      ).toUpperCase()
      const motivo = sanitizarTextoPdf(oc.motivo || '-').slice(0, 44)
      const jQta = `${sanitizarTextoPdf(oc.codigo_j || '-')} / ${sanitizarTextoPdf(oc.codigo_qta || '-')}`

      paginaAtual.drawText(`#${sanitizarTextoPdf(oc.numero_ocorrencia || 'S/N')}`, {
        x: marginX + 4,
        y: cursorY - 8,
        size: 7.5,
        font: fontBold,
        color: rgb(0.1, 0.14, 0.2),
      })
      paginaAtual.drawText(sanitizarTextoPdf(formatarDataHoraBr(oc.criado_em)), {
        x: marginX + 54,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })
      paginaAtual.drawText(sanitizarTextoPdf(oc.status_ocorrencia || '-'), {
        x: marginX + 150,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })
      paginaAtual.drawText(sanitizarTextoPdf(oc.prioridade || '-'), {
        x: marginX + 225,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })
      paginaAtual.drawText(municipio.slice(0, 18), {
        x: marginX + 275,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })
      paginaAtual.drawText(prefixos.slice(0, 16), {
        x: marginX + 375,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })
      paginaAtual.drawText(motivo, {
        x: marginX + 465,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })
      paginaAtual.drawText(jQta.slice(0, 18), {
        x: marginX + 705,
        y: cursorY - 8,
        size: 7.2,
        font: fontRegular,
        color: rgb(0.15, 0.2, 0.28),
      })

      paginaAtual.drawLine({
        start: { x: marginX, y: cursorY - 12 },
        end: { x: pageWidth - marginX, y: cursorY - 12 },
        thickness: 0.4,
        color: rgb(0.84, 0.87, 0.91),
      })
      cursorY -= 15
    }

    // Secao detalhada da ocorrencia selecionada (se informada)
    const ocDet =
      ocorrencias.find((o: any) => o.id === ocorrenciaDetalheId) || ocorrencias[0] || null

    if (ocDet) {
      garantirEspaco(42)
      cursorY -= 10
      paginaAtual.drawText(
        sanitizarTextoPdf(
          `FLUXO CRONOLOGICO DETALHADO - OCORRENCIA #${ocDet.numero_ocorrencia || 'S/N'} (${ocDet.status_ocorrencia || '-'})`
        ),
        {
          x: marginX,
          y: cursorY - 8,
          size: 9,
          font: fontBold,
          color: rgb(0.91, 0.34, 0.04),
        }
      )
      cursorY -= 18

      const eventosDetalhe: string[] = []
      eventosDetalhe.push(
        `${formatarDataHoraBr(ocDet.criado_em)} [ABERTURA TARM] - ${ocDet.criado_por_nome || 'TARM'}: Motivo ${ocDet.motivo || '-'} | Prioridade ${ocDet.prioridade || '-'}`
      )

      for (const emp of empenhos.filter((e: any) => e.ocorrencia_id === ocDet.id)) {
        eventosDetalhe.push(
          `${formatarDataHoraBr(emp.criado_em)} [EMPENHO VTR] - ${emp.prefixo || 'VTR'} (${emp.status_empenho || '-'}) | Acionamento: ${emp.h_acionamento || '-'} | QTI: ${emp.h_saida_base || '-'} | QTH: ${emp.h_chegada_qth || '-'} | Saida QTH: ${emp.h_saida_qth || '-'} | Saude: ${emp.h_chegada_saude || '-'} | Encerr.: ${emp.h_encerramento || '-'}`
        )
      }

      for (const evo of evolucoes.filter((e: any) => e.ocorrencia_id === ocDet.id)) {
        eventosDetalhe.push(
          `${formatarDataHoraBr(evo.criado_em)} [EVOLUCAO ${evo.origem_aba || 'REGULADOR'}] - ${evo.autor_nome || 'REGULACAO'}: ${evo.evolucao_texto || evo.quadro_clinico || '-'}`
        )
      }

      for (const rem of remanejamentos.filter(
        (r: any) => r.ocorrencia_origem_id === ocDet.id || r.ocorrencia_destino_id === ocDet.id
      )) {
        eventosDetalhe.push(
          `${formatarDataHoraBr(rem.solicitado_em)} [REMANEJAMENTO ${rem.status || '-'}] - VTR ${rem.prefixo || '-'}: ${rem.motivo_central || '-'}`
        )
      }

      for (const log of logsAuditoria.filter((l: any) => String(l.registro_id) === String(ocDet.id))) {
        eventosDetalhe.push(
          `${formatarDataHoraBr(log.criado_em)} [LOG ${log.acao || 'EVENTO'}] - ${log.usuario_nome || 'SISTEMA'} (${log.origem || '-'}): ${log.campo_alterado || ''} "${log.valor_anterior ?? '-'}" -> "${log.valor_novo ?? '-'}"`
        )
      }

      for (const evTxt of eventosDetalhe) {
        const linhas = quebrarLinhas(`• ${evTxt}`, 132)
        for (const linha of linhas) {
          garantirEspaco(12)
          paginaAtual.drawText(linha, {
            x: marginX + 4,
            y: cursorY - 7,
            size: 7.2,
            font: fontRegular,
            color: rgb(0.12, 0.16, 0.23),
          })
          cursorY -= 11
        }
      }
    }

    const pdfBytes: Uint8Array = await pdfDoc.save()
    const sha256Final = await calcularSha256Hex(pdfBytes)
    const { assinaturaHex, algoritmo } = await assinarBytes(pdfBytes)

    // Registra trilha imutavel da emissao do PDF na tabela audit_logs (sem tocar nas ocorrencias)
    await adminClient.from('audit_logs').insert({
      usuario_id: perfil.id,
      acao: 'EXPORTAR_PDF_AUDITORIA_ASSINADO',
      tabela_afetada: 'auditoria_pdf_assinado',
      registro_id: ocDet?.id || null,
      detalhes: {
        codigo_verificacao: codigoVerificacao,
        sha256_dados: sha256Dados,
        sha256_final: sha256Final,
        algoritmo_assinatura: algoritmo,
        assinatura_hex: assinaturaHex,
        auditor_nome: auditorNome,
        auditor_cargo: cargo,
        auditor_matricula: auditorMatricula,
        auditor_email: auditorEmail,
        filtros_resumo: filtrosResumo,
        total_ocorrencias: ocorrencias.length,
        emitido_em: emitidoEmIso,
      },
    })

    return new Response(paraUint8Array(pdfBytes), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="auditoria-qth-logs-${codigoVerificacao}.pdf"`,
        'X-Audit-Sha256': sha256Final,
        'X-Audit-Signature': assinaturaHex,
        'X-Audit-Algo': algoritmo,
        'X-Audit-Code': codigoVerificacao,
      },
    })
  } catch (err: any) {
    return new Response(
      JSON.stringify({ erro: err?.message || 'Erro interno ao gerar PDF assinado de auditoria.' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }
})
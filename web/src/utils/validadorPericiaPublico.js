import { supabase } from '../lib/supabase'

const SHA256_REGEX = /^[a-f0-9]{64}$/

export async function calcularSha256ArquivoLocal(file) {
  if (!file) {
    throw new Error('Nenhum arquivo selecionado.')
  }

  const buffer = await file.arrayBuffer()
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function verificarHashPericiaPublico(sha256Hex) {
  const normalizado = String(sha256Hex || '').trim().toLowerCase()
  if (!SHA256_REGEX.test(normalizado)) {
    throw new Error('Hash SHA-256 inválido.')
  }

  const { data, error } = await supabase.functions.invoke('auditoria-pdf-assinado', {
    body: {
      acao: 'VERIFICAR_HASH',
      sha256: normalizado,
    },
  })

  if (error) {
    throw new Error(error.message || 'Falha ao consultar validação no servidor.')
  }

  return {
    autentico: Boolean(data?.autentico),
    sha256: String(data?.sha256 || normalizado),
    codigo_verificacao: data?.codigo_verificacao || null,
    emitido_em: data?.emitido_em || null,
  }
}
import { useRef, useState } from 'react'
import { ShieldCheck, ShieldAlert, FileCheck2, Upload } from 'lucide-react'
import {
  calcularSha256ArquivoLocal,
  verificarHashPericiaPublico,
} from '../utils/validadorPericiaPublico'

export default function ValidarPericiaPage() {
  const inputRef = useRef(null)
  const [verificando, setVerificando] = useState(false)
  const [erro, setErro] = useState('')
  const [resultado, setResultado] = useState(null)

  async function handleArquivoSelecionado(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setErro('')
    setResultado(null)
    setVerificando(true)

    try {
      const sha256Local = await calcularSha256ArquivoLocal(file)
      const resposta = await verificarHashPericiaPublico(sha256Local)
      setResultado({
        nomeArquivo: file.name,
        ...resposta,
      })
    } catch (err) {
      setErro(err?.message || 'Erro ao verificar o documento.')
    } finally {
      setVerificando(false)
    }
  }

  return (
    <div className="min-h-screen bg-qth-bg text-white flex items-center justify-center p-4">
      <div className="max-w-xl w-full bg-qth-card border border-slate-700/80 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-700/70 pb-4">
          <FileCheck2 className="w-7 h-7 text-qth-orange shrink-0" />
          <div>
            <h1 className="text-base font-extrabold uppercase tracking-wide text-white">
              Validação Pública de Documento Pericial
            </h1>
            <p className="text-xs text-slate-400">
              O hash SHA-256 é calculado localmente no seu navegador; o arquivo não é enviado ao servidor.
            </p>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          onChange={handleArquivoSelecionado}
          className="hidden"
        />

        <button
          type="button"
          disabled={verificando}
          onClick={() => inputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 bg-qth-orange hover:bg-orange-600 disabled:opacity-60 text-white font-bold py-3 px-4 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          <span>{verificando ? 'CALCULANDO SHA-256 E VERIFICANDO...' : 'SELECIONAR PDF PARA VERIFICAR'}</span>
        </button>

        {erro && (
          <div className="bg-red-950/60 border border-red-700/70 rounded-xl p-3 text-xs text-red-200">
            {erro}
          </div>
        )}

        {resultado && (
          <div
            className={`rounded-xl p-4 border space-y-2 text-xs ${
              resultado.autentico
                ? 'bg-emerald-950/50 border-emerald-600/70 text-emerald-200'
                : 'bg-amber-950/50 border-amber-600/70 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 font-bold uppercase">
              {resultado.autentico ? (
                <>
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>DOCUMENTO AUTÊNTICO E ÍNTEGRO</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                  <span>DOCUMENTO NÃO RECONHECIDO OU ALTERADO</span>
                </>
              )}
            </div>

            <p className="text-[11px] break-all">
              <span className="font-semibold">Arquivo:</span> {resultado.nomeArquivo}
            </p>
            <p className="text-[11px] break-all font-mono">
              <span className="font-sans font-semibold">SHA-256:</span> {resultado.sha256}
            </p>
            {resultado.autentico && (
              <>
                <p className="text-[11px]">
                  <span className="font-semibold">Código de Verificação:</span>{' '}
                  {resultado.codigo_verificacao || '-'}
                </p>
                <p className="text-[11px]">
                  <span className="font-semibold">Emitido em:</span>{' '}
                  {resultado.emitido_em
                    ? new Date(resultado.emitido_em).toLocaleString('pt-BR', {
                        timeZone: 'America/Sao_Paulo',
                      })
                    : '-'}
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
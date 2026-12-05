import { AlertTriangle, ArrowLeft, FileCheck2, Home, LogOut, RotateCcw, ShieldAlert, Compass } from 'lucide-react'

function resolverConfiguracaoErro({ codigo, titulo, descricao }) {
  const codigoNormalizado = String(codigo || 'ERRO').toUpperCase()

  if (codigoNormalizado === '404') {
    return {
      badge: 'HTTP 404 • ROTA NÃO ENCONTRADA',
      icone: Compass,
      corIcone: 'text-qth-orange',
      corBadge: 'bg-orange-500/15 text-orange-300 border-orange-500/40',
      tituloPadrao: 'Página não encontrada',
      descricaoPadrao: 'O endereço acessado não corresponde a nenhuma rota ativa do sistema.',
    }
  }

  if (codigoNormalizado === '403') {
    return {
      badge: 'HTTP 403 • ACESSO RESTRITO',
      icone: ShieldAlert,
      corIcone: 'text-amber-400',
      corBadge: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      tituloPadrao: titulo || 'Acesso Restrito à Central',
      descricaoPadrao: descricao || 'Seu usuário não possui permissão para acessar este recurso ou módulo.',
    }
  }

  return {
    badge: `ERRO ${codigoNormalizado} • FALHA OPERACIONAL`,
    icone: AlertTriangle,
    corIcone: 'text-red-400',
    corBadge: 'bg-red-500/15 text-red-300 border-red-500/40',
    tituloPadrao: 'Falha inesperada na aplicação',
    descricaoPadrao: 'Ocorreu um erro ao carregar ou processar a solicitação.',
  }
}

export default function PaginaErro({
  codigo = '404',
  titulo = '',
  descricao = '',
  detalhe = '',
  onVoltar = null,
  onTentarNovamente = null,
  onSair = null,
  onIrValidacao = null,
}) {
  const config = resolverConfiguracaoErro({ codigo, titulo, descricao })
  const IconePrincipal = config.icone

  return (
    <div className="min-h-screen bg-qth-bg text-white flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-qth-card border border-slate-700/80 rounded-2xl p-6 space-y-5 shadow-xl">
        <div className="space-y-3 text-center">
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold tracking-wider uppercase ${config.corBadge}`}>
            <span>{config.badge}</span>
          </div>

          <IconePrincipal className={`w-12 h-12 mx-auto ${config.corIcone}`} />

          <h1 className="text-lg font-extrabold uppercase tracking-wide text-white">
            {titulo || config.tituloPadrao}
          </h1>

          <p className="text-xs text-slate-300 leading-relaxed">
            {descricao || config.descricaoPadrao}
          </p>
        </div>

        {detalhe && (
          <div className="bg-slate-900/80 border border-slate-700/70 rounded-xl px-3.5 py-2.5 text-[11px] text-slate-300 break-all">
            <span className="font-semibold text-slate-400">Detalhe: </span>
            <span className="font-mono text-slate-200">{detalhe}</span>
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          {typeof onTentarNovamente === 'function' && (
            <button
              type="button"
              onClick={onTentarNovamente}
              className="w-full flex items-center justify-center gap-2 bg-qth-orange hover:bg-orange-600 text-white font-bold py-2.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Tentar novamente</span>
            </button>
          )}

          {typeof onVoltar === 'function' && (
            <button
              type="button"
              onClick={onVoltar}
              className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
            >
              {typeof onTentarNovamente === 'function' ? (
                <ArrowLeft className="w-4 h-4" />
              ) : (
                <Home className="w-4 h-4" />
              )}
              <span>Voltar ao início</span>
            </button>
          )}

          {typeof onIrValidacao === 'function' && (
            <button
              type="button"
              onClick={onIrValidacao}
              className="w-full flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold py-2.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
            >
              <FileCheck2 className="w-4 h-4 text-qth-orange" />
              <span>Validar documento pericial</span>
            </button>
          )}

          {typeof onSair === 'function' && (
            <button
              type="button"
              onClick={onSair}
              className="w-full flex items-center justify-center gap-2 bg-qth-red hover:bg-red-700 text-white font-bold py-2.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sair</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
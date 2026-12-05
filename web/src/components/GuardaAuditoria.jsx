import { ShieldAlert, ArrowLeft, Lock } from 'lucide-react'
import { usuarioPodeAcessarAuditoria } from '../services/auditoriaReadOnlyService'

export default function GuardaAuditoria({ perfil, onVoltarCentral, children }) {
  if (usuarioPodeAcessarAuditoria(perfil)) {
    return (
      <div className="space-y-3">
        <div className="bg-slate-900/90 border border-slate-700 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <Lock className="w-3.5 h-3.5 text-qth-orange shrink-0" />
            <span className="font-bold uppercase">
              Módulo de Auditoria • Modo Somente Leitura (Sem Alteração de Dados)
            </span>
          </div>
          {onVoltarCentral && (
            <button
              type="button"
              onClick={onVoltarCentral}
              className="flex items-center gap-1 text-xs font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>VOLTAR</span>
            </button>
          )}
        </div>
        {children}
      </div>
    )
  }

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-qth-card border border-slate-700 rounded-2xl p-6 text-center space-y-4">
        <ShieldAlert className="w-11 h-11 text-qth-yellow mx-auto" />
        <h2 className="text-base font-extrabold text-white uppercase">
          Acesso Restrito à Auditoria
        </h2>
        <p className="text-xs text-slate-300">
          O módulo de auditoria em <strong>/auditoria</strong> é exclusivo para usuários ativos com cargo de{' '}
          <strong>COORDENADOR</strong> ou <strong>GESTOR</strong>.
        </p>
        {onVoltarCentral && (
          <button
            type="button"
            onClick={onVoltarCentral}
            className="w-full bg-qth-orange hover:bg-orange-600 text-white font-bold py-2 rounded-lg text-xs cursor-pointer"
          >
            VOLTAR PARA A CENTRAL
          </button>
        )}
      </div>
    </div>
  )
}
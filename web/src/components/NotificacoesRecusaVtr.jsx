import { useState } from 'react'
import { X, AlertTriangle, RotateCcw, UserPlus, Send } from 'lucide-react'
import { formatarEnderecoOcorrencia } from '../utils/painelCentralHelpers'

export default function NotificacoesRecusaVtr({
    notificacoes = [],
    salvandoSecao = false,
    onFecharNotificacao,
    onReempenharViatura,
    onSelecionarOutroRecurso,
}) {
    const [abertosTextoId, setAbertosTextoId] = useState({})
    const [mensagensTexto, setMensagensTexto] = useState({})
    const [enviandoId, setEnviandoId] = useState(null)

    if (!Array.isArray(notificacoes) || notificacoes.length === 0) {
        return null
    }

    function alternarCaixaMensagem(notifId) {
        setAbertosTextoId((prev) => ({
            ...prev,
            [notifId]: !prev[notifId],
        }))
    }

    function alterarMensagem(notifId, valor) {
        setMensagensTexto((prev) => ({
            ...prev,
            [notifId]: valor,
        }))
    }

    async function confirmarReempenho(notif) {
        if (!notif || enviandoId === notif.id || salvandoSecao) return
        const texto = (mensagensTexto[notif.id] || '').trim()
        setEnviandoId(notif.id)
        try {
            await onReempenharViatura?.(notif, texto)
            setAbertosTextoId((prev) => {
                const copia = { ...prev }
                delete copia[notif.id]
                return copia
            })
            setMensagensTexto((prev) => {
                const copia = { ...prev }
                delete copia[notif.id]
                return copia
            })
        } finally {
            setEnviandoId(null)
        }
    }

    return (
        <div className="fixed bottom-4 right-4 z-[65] flex flex-col-reverse gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none">
            {notificacoes.map((notif) => {
                const oc = notif.ocorrencia || {}
                const emp = notif.empenho || {}
                const dir = emp.direcionamento_solicitacao || {}
                const caixaAberta = Boolean(abertosTextoId[notif.id])
                const textoAtual = mensagensTexto[notif.id] || ''
                const estaEnviando = enviandoId === notif.id
                const motivoRecusa =
                    dir.justificativa_recusa || 'RECUSADO PELO CONDUTOR'
                const prefixoVtr = (
                    emp.prefixo ||
                    notif.prefixo ||
                    'VTR'
                )
                    .toString()
                    .trim()
                    .toUpperCase()
                const numOc = (
                    oc.numero_ocorrencia ||
                    notif.numeroOcorrencia ||
                    'S/N'
                )
                    .toString()
                    .trim()
                    .toUpperCase()
                const enderecoFmt = oc.id
                    ? formatarEnderecoOcorrencia(oc)
                    : notif.endereco || 'ENDEREÇO NÃO INFORMADO'
                const horaRecusa = dir.recusado_em
                    ? new Date(dir.recusado_em).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                      })
                    : ''

                return (
                    <div
                        key={notif.id}
                        className="pointer-events-auto bg-qth-card border-2 border-qth-orange rounded-xl shadow-2xl overflow-hidden"
                    >
                        <div className="bg-qth-bg/95 border-b border-slate-700/80 px-3 py-2 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                                <button
                                    type="button"
                                    onClick={() => onFecharNotificacao?.(notif.id)}
                                    className="p-1 rounded-md bg-slate-800 hover:bg-qth-red text-slate-200 hover:text-white cursor-pointer shrink-0 transition-colors"
                                    title="Fechar aviso sem fazer nada"
                                    aria-label="Fechar aviso"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                                <span className="text-[11px] font-extrabold text-qth-orange uppercase flex items-center gap-1 truncate">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    RECUSA DE VTR • {prefixoVtr}
                                </span>
                            </div>
                            {horaRecusa && (
                                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                    {horaRecusa}
                                </span>
                            )}
                        </div>

                        <div className="p-3 space-y-2 text-xs">
                            <div className="space-y-0.5">
                                <p className="font-extrabold text-white uppercase">
                                    OCORRÊNCIA #{numOc}
                                    {oc.tipo_atendimento
                                        ? ` • ${String(oc.tipo_atendimento).toUpperCase()}`
                                        : ''}
                                </p>
                                <p className="text-[11px] text-slate-300 uppercase">
                                    <strong>MOTIVO:</strong>{' '}
                                    {oc.motivo || notif.motivo || 'NÃO INFORMADO'}
                                </p>
                                <p className="text-[11px] text-slate-400 uppercase line-clamp-2">
                                    <strong>LOCAL:</strong> {enderecoFmt}
                                </p>
                            </div>

                            <div className="bg-red-950/35 border border-red-500/50 rounded-lg px-2.5 py-1.5">
                                <p className="text-[10px] font-extrabold text-red-300 uppercase">
                                    MOTIVO DA RECUSA ({prefixoVtr}):
                                </p>
                                <p className="text-[11px] font-bold text-red-100 uppercase">
                                    {motivoRecusa}
                                </p>
                            </div>

                            {caixaAberta && (
                                <div className="bg-qth-bg/90 border border-amber-500/50 rounded-lg p-2 space-y-1.5">
                                    <label className="block text-[10px] font-extrabold text-amber-300 uppercase">
                                        MENSAGEM PARA O CARD DA VTR (MOTIVO DO REEMPENHO):
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={textoAtual}
                                        disabled={estaEnviando || salvandoSecao}
                                        onChange={(e) =>
                                            alterarMensagem(notif.id, e.target.value)
                                        }
                                        placeholder="Ex.: Pode concluir a limpeza/reposição e aguardar ou seguir..."
                                        className="w-full bg-qth-card border border-slate-600 rounded-md p-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                                    />
                                    <div className="flex items-center justify-end gap-1.5">
                                        <button
                                            type="button"
                                            disabled={estaEnviando || salvandoSecao}
                                            onClick={() => alternarCaixaMensagem(notif.id)}
                                            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold uppercase cursor-pointer"
                                        >
                                            CANCELAR
                                        </button>
                                        <button
                                            type="button"
                                            disabled={estaEnviando || salvandoSecao}
                                            onClick={() => confirmarReempenho(notif)}
                                            className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black text-[10px] font-extrabold uppercase flex items-center gap-1 cursor-pointer"
                                        >
                                            <Send className="w-3 h-3" />
                                            {estaEnviando ? 'ENVIANDO...' : 'ENVIAR'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={estaEnviando || salvandoSecao}
                                    onClick={() => alternarCaixaMensagem(notif.id)}
                                    className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-extrabold py-1.5 px-2 rounded-lg text-[10px] uppercase flex items-center justify-center gap-1 cursor-pointer transition-colors"
                                >
                                    <RotateCcw className="w-3 h-3 shrink-0" />
                                    <span>EMPENHAR NOVAMENTE</span>
                                </button>

                                <button
                                    type="button"
                                    disabled={estaEnviando || salvandoSecao}
                                    onClick={() => onSelecionarOutroRecurso?.(notif)}
                                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold py-1.5 px-2 rounded-lg text-[10px] uppercase flex items-center justify-center gap-1 cursor-pointer transition-colors"
                                >
                                    <UserPlus className="w-3 h-3 shrink-0" />
                                    <span>EMPENHAR NOVO RECURSO</span>
                                </button>
                            </div>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}
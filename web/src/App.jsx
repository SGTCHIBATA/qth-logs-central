import { useEffect, useState, lazy, Suspense } from 'react'
import { supabase } from './lib/supabase'
import Login from './components/Login'
import PrimeiroAcesso from './components/PrimeiroAcesso'
import GuardaAuditoria from './components/GuardaAuditoria'
import PaginaErro from './pages/PaginaErro'
import {
  Building,
  Building2,
  ClipboardCheck,
  LogOut,
  MapPin,
  Radio,
  Settings,
  Truck,
  User,
} from 'lucide-react'

const PainelCentral = lazy(() => import('./components/PainelCentral'))
const PainelFrota = lazy(() => import('./components/PainelFrota'))
const PainelBases = lazy(() => import('./components/PainelBases'))
const PainelRegionaisSaude = lazy(() => import('./components/PainelRegionaisSaude'))
const PainelGestor = lazy(() => import('./components/PainelGestor'))
const PainelInstituicoes = lazy(() => import('./components/PainelInstituicoes'))
const PainelPerfil = lazy(() => import('./components/PainelPerfil'))
const AuditoriaJanelaPage = lazy(() => import('./pages/AuditoriaJanelaPage'))
const ValidarPericiaPage = lazy(() => import('./pages/ValidarPericiaPage'))

const ROTAS_CONHECIDAS = new Set(['', '/', '/auditoria', '/validar-pericia', '/verificar-pericia'])

function normalizarCaminho() {
  return window.location.pathname.replace(/\/+$/, '').toLowerCase()
}

function isRotaAuditoriaAtual() {
  return normalizarCaminho() === '/auditoria'
}

function isRotaValidarPericiaAtual() {
  const caminho = normalizarCaminho()
  return caminho === '/validar-pericia' || caminho === '/verificar-pericia'
}

function isRotaDesconhecidaAtual() {
  return !ROTAS_CONHECIDAS.has(normalizarCaminho())
}

export default function App() {
  const [session, setSession] = useState(null)
  const [perfil, setPerfil] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [erroSessao, setErroSessao] = useState('')
  const [abaAtiva, setAbaAtiva] = useState('CENTRAL')
  const [abasVisitadas, setAbasVisitadas] = useState({ CENTRAL: true })
  const [rotaAuditoria, setRotaAuditoria] = useState(() => isRotaAuditoriaAtual())
  const [rotaValidarPericia, setRotaValidarPericia] = useState(() => isRotaValidarPericiaAtual())
  const [rotaNaoEncontrada, setRotaNaoEncontrada] = useState(() => isRotaDesconhecidaAtual())

  function sincronizarRotas() {
    setRotaAuditoria(isRotaAuditoriaAtual())
    setRotaValidarPericia(isRotaValidarPericiaAtual())
    setRotaNaoEncontrada(isRotaDesconhecidaAtual())
  }

  useEffect(() => {
    function handlePopState() {
      sincronizarRotas()
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  function navegarParaAuditoria() {
    if (normalizarCaminho() !== '/auditoria') {
      window.history.pushState({}, '', '/auditoria')
    }
    sincronizarRotas()
  }

  function navegarParaValidarPericia() {
    if (!isRotaValidarPericiaAtual()) {
      window.history.pushState({}, '', '/verificar-pericia')
    }
    sincronizarRotas()
  }

  function voltarParaPainelCentral() {
    const caminho = normalizarCaminho()
    if (
      caminho === '/auditoria' ||
      caminho === '/validar-pericia' ||
      caminho === '/verificar-pericia' ||
      !ROTAS_CONHECIDAS.has(caminho)
    ) {
      window.history.pushState({}, '', '/')
    }
    sincronizarRotas()
  }

  useEffect(() => {
    setAbasVisitadas((prev) => (prev[abaAtiva] ? prev : { ...prev, [abaAtiva]: true }))
  }, [abaAtiva])

  useEffect(() => {
    function handleCliqueAreaVazia(e) {
      const clicouEmInterativo = e.target.closest(
        'input, textarea, select, button, a, label, [data-qth-interactive="true"]'
      )
      if (!clicouEmInterativo) {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        window.dispatchEvent(
          new CustomEvent('qth-fechar-menus', { detail: { originId: null } })
        )
      }
    }

    document.addEventListener('mousedown', handleCliqueAreaVazia)
    return () => document.removeEventListener('mousedown', handleCliqueAreaVazia)
  }, [])

  async function inicializarSessao() {
    setErroSessao('')
    setCarregando(true)
    try {
      const {
        data: { session: sessaoAtual },
        error,
      } = await supabase.auth.getSession()
      if (error) {
        setErroSessao(error.message || 'Falha ao consultar sessão ativa.')
        setCarregando(false)
        return
      }
      setSession(sessaoAtual)
      if (sessaoAtual?.user?.id) {
        await carregarPerfil(sessaoAtual.user.id, { bloquearTela: true })
      } else {
        setCarregando(false)
      }
    } catch (err) {
      setErroSessao(err?.message || 'Erro inesperado ao verificar sessão.')
      setCarregando(false)
    }
  }

  useEffect(() => {
    let ativo = true

    supabase.auth
      .getSession()
      .then(({ data: { session: sessaoAtual }, error }) => {
        if (!ativo) return
        if (error) {
          setErroSessao(error.message || 'Falha ao consultar sessão ativa.')
          setCarregando(false)
          return
        }
        setSession(sessaoAtual)
        if (sessaoAtual?.user?.id) {
          carregarPerfil(sessaoAtual.user.id, { bloquearTela: true })
        } else {
          setCarregando(false)
        }
      })
      .catch((err) => {
        if (!ativo) return
        setErroSessao(err?.message || 'Erro inesperado ao verificar sessão.')
        setCarregando(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, novaSessao) => {
      if (!ativo) return
      setErroSessao('')
      setSession(novaSessao)

      if (!novaSessao) {
        setPerfil(null)
        setCarregando(false)
        return
      }

      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        carregarPerfil(novaSessao.user.id, { bloquearTela: !perfil })
      } else if (event === 'TOKEN_REFRESHED' && !perfil) {
        carregarPerfil(novaSessao.user.id, { bloquearTela: false })
      }
    })

    return () => {
      ativo = false
      subscription.unsubscribe()
    }
  }, [])

  async function carregarPerfil(userId, { bloquearTela = false } = {}) {
    if (bloquearTela) setCarregando(true)
    const { data, error } = await supabase
      .from('perfis')
      .select('*')
      .eq('id', userId)
      .single()

    if (!error && data) {
      setPerfil(data)
    } else if (!perfil) {
      setPerfil(null)
    }
    if (bloquearTela) setCarregando(false)
  }

  async function handleLogout() {
    await supabase.auth.signOut()
  }

  if (rotaValidarPericia) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-qth-bg flex items-center justify-center">
            <span className="text-sm text-slate-400 animate-pulse">CARREGANDO VALIDADOR...</span>
          </div>
        }
      >
        <ValidarPericiaPage />
      </Suspense>
    )
  }

  if (rotaNaoEncontrada) {
    return (
      <PaginaErro
        codigo="404"
        detalhe={window.location.pathname}
        onVoltar={voltarParaPainelCentral}
        onIrValidacao={navegarParaValidarPericia}
      />
    )
  }

  if (erroSessao) {
    return (
      <PaginaErro
        codigo="500"
        titulo="Falha ao verificar sessão"
        descricao="Não foi possível validar sua sessão ou comunicação com o servidor no momento."
        detalhe={erroSessao}
        onTentarNovamente={inicializarSessao}
        onVoltar={voltarParaPainelCentral}
      />
    )
  }

  if (carregando) {
    return (
      <div className="min-h-screen bg-qth-bg flex items-center justify-center">
        <span className="text-sm text-slate-400 animate-pulse">VERIFICANDO SESSÃO...</span>
      </div>
    )
  }

  if (!session) {
    return <Login />
  }

  const cargo = (perfil?.cargo || '').toUpperCase()
  const nomeUsuario = (perfil?.nome_completo || session.user.email).toUpperCase()
  const isMaster = Boolean(perfil?.is_platform_owner)

  if (!perfil || perfil.ativo === false || cargo === 'TRIPULANTE') {
    const motivoRestricao =
      perfil?.ativo === false
        ? 'Seu usuário está inativo no sistema. Procure a coordenação.'
        : cargo === 'TRIPULANTE'
          ? 'Seu perfil é operacional de viatura. Utilize o aplicativo móvel QTH Logs.'
          : 'Seu usuário ainda não possui um perfil operacional vinculado.'

    return (
      <PaginaErro
        codigo="403"
        titulo="Acesso Restrito à Central"
        descricao={motivoRestricao}
        detalhe={cargo ? `Perfil: ${cargo}` : session.user.email}
        onSair={handleLogout}
      />
    )
  }

  if (perfil.primeiro_acesso) {
    return (
      <PrimeiroAcesso
        perfil={perfil}
        onConcluido={() => carregarPerfil(session.user.id, { bloquearTela: false })}
        onLogout={handleLogout}
      />
    )
  }

  const isGestorOuCoord = cargo === 'GESTOR' || cargo === 'COORDENADOR'
  const podeAcessarFrota = isGestorOuCoord || cargo === 'RADIO OPERADOR'
  const podeAcessarBases = isGestorOuCoord || isMaster

  return (
    <div className="min-h-screen bg-qth-bg text-white flex flex-col">
      <header className="bg-qth-card border-b border-slate-700/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="font-extrabold text-qth-orange tracking-wide text-base">
            QTH LOGS
          </span>

          <nav className="flex items-center gap-1 flex-wrap">
            <button
              onClick={() => {
                voltarParaPainelCentral()
                setAbaAtiva('CENTRAL')
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                !rotaAuditoria && abaAtiva === 'CENTRAL'
                  ? 'bg-qth-orange text-white'
                  : 'text-slate-300 hover:bg-slate-700/60'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>CENTRAL</span>
            </button>

            {podeAcessarFrota && (
              <button
                onClick={() => {
                  voltarParaPainelCentral()
                  setAbaAtiva('FROTA')
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !rotaAuditoria && abaAtiva === 'FROTA'
                    ? 'bg-qth-orange text-white'
                    : 'text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>FROTA</span>
              </button>
            )}

            {podeAcessarBases && (
              <button
                onClick={() => {
                  voltarParaPainelCentral()
                  setAbaAtiva('BASES')
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !rotaAuditoria && abaAtiva === 'BASES'
                    ? 'bg-qth-orange text-white'
                    : 'text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                <Building className="w-3.5 h-3.5" />
                <span>BASES</span>
              </button>
            )}

            {isGestorOuCoord && (
              <button
                onClick={() => {
                  voltarParaPainelCentral()
                  setAbaAtiva('GESTOR')
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !rotaAuditoria && abaAtiva === 'GESTOR'
                    ? 'bg-qth-orange text-white'
                    : 'text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>GESTOR</span>
              </button>
            )}

            {isGestorOuCoord && (
              <button
                onClick={navegarParaAuditoria}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  rotaAuditoria
                    ? 'bg-qth-orange text-white'
                    : 'text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>AUDITORIA</span>
              </button>
            )}

            {isMaster && (
              <button
                onClick={() => {
                  voltarParaPainelCentral()
                  setAbaAtiva('REGIONAIS')
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !rotaAuditoria && abaAtiva === 'REGIONAIS'
                    ? 'bg-qth-orange text-white'
                    : 'text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>REGIONAIS</span>
              </button>
            )}

            {isMaster && (
              <button
                onClick={() => {
                  voltarParaPainelCentral()
                  setAbaAtiva('INSTITUICOES')
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !rotaAuditoria && abaAtiva === 'INSTITUICOES'
                    ? 'bg-qth-orange text-white'
                    : 'text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>INSTITUIÇÕES</span>
              </button>
            )}

            <button
              onClick={() => {
                voltarParaPainelCentral()
                setAbaAtiva('PERFIL')
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                !rotaAuditoria && abaAtiva === 'PERFIL'
                  ? 'bg-qth-orange text-white'
                  : 'text-slate-300 hover:bg-slate-700/60'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>PERFIL</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <p className="text-xs font-bold text-white leading-tight">{nomeUsuario}</p>
            <p className="text-[10px] text-qth-orange font-semibold">{cargo}</p>
          </div>
          <button
            onClick={handleLogout}
            title="Sair do sistema"
            className="p-2 rounded-lg bg-slate-800 hover:bg-qth-red/80 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 p-3 sm:p-4 max-w-7xl w-full mx-auto">
        <Suspense
          fallback={
            <div className="text-center py-10 text-xs text-slate-400 animate-pulse">
              CARREGANDO MÓDULO...
            </div>
          }
        >
          {rotaAuditoria ? (
            <GuardaAuditoria perfil={perfil} onVoltarCentral={voltarParaPainelCentral}>
              <AuditoriaJanelaPage perfil={perfil} session={session} />
            </GuardaAuditoria>
          ) : (
            <>
              {abasVisitadas.CENTRAL && (
                <div className={abaAtiva === 'CENTRAL' ? 'block' : 'hidden'}>
                  <PainelCentral perfil={perfil} />
                </div>
              )}

              {abasVisitadas.FROTA && podeAcessarFrota && (
                <div className={abaAtiva === 'FROTA' ? 'block' : 'hidden'}>
                  <PainelFrota perfil={perfil} />
                </div>
              )}

              {abasVisitadas.BASES && podeAcessarBases && (
                <div className={abaAtiva === 'BASES' ? 'block' : 'hidden'}>
                  <PainelBases perfil={perfil} />
                </div>
              )}

              {abasVisitadas.GESTOR && isGestorOuCoord && (
                <div className={abaAtiva === 'GESTOR' ? 'block' : 'hidden'}>
                  <PainelGestor perfilLogado={perfil} />
                </div>
              )}

              {abasVisitadas.REGIONAIS && isMaster && (
                <div className={abaAtiva === 'REGIONAIS' ? 'block' : 'hidden'}>
                  <PainelRegionaisSaude perfil={perfil} />
                </div>
              )}

              {abasVisitadas.INSTITUICOES && isMaster && (
                <div className={abaAtiva === 'INSTITUICOES' ? 'block' : 'hidden'}>
                  <PainelInstituicoes perfilLogado={perfil} />
                </div>
              )}

              {abasVisitadas.PERFIL && (
                <div className={abaAtiva === 'PERFIL' ? 'block' : 'hidden'}>
                  <PainelPerfil
                    perfil={perfil}
                    sessionEmail={session.user.email}
                    onPerfilAtualizado={() => carregarPerfil(session.user.id, { bloquearTela: false })}
                  />
                </div>
              )}
            </>
          )}
        </Suspense>
      </main>
    </div>
  )
}
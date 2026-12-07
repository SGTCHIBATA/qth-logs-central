import { useEffect, useMemo, useRef, useState } from 'react'
import {
    FileSpreadsheet,
    FileText,
    Download,
    RefreshCw,
    Search,
    Clock,
    Eye,
    Lock,
    ShieldCheck,
    FileCheck2,
    AlertTriangle,
} from 'lucide-react'
import {
    carregarDadosAuditoriaSomenteLeitura,
    obterIdentidadeAuditor,
} from '../services/auditoriaReadOnlyService'
import {
    exportarAuditoriaCsv,
    exportarAuditoriaExcel,
    exportarAuditoriaWord,
    gerarPdfAuditoriaAssinadoServidor,
    verificarAutenticidadePdfServidor,
} from '../utils/exportadoresAuditoria'

export default function AuditoriaJanelaPage({ perfil, session }) {
    const auditor = useMemo(() => obterIdentidadeAuditor(perfil, session), [perfil, session])
    const inputVerificarPdfRef = useRef(null)

    const [carregando, setCarregando] = useState(true)
    const [gerandoPdf, setGerandoPdf] = useState(false)
    const [verificandoPdf, setVerificandoPdf] = useState(false)
    const [erro, setErro] = useState('')
    const [seloPdfGerado, setSeloPdfGerado] = useState(null)
    const [resultadoVerificacao, setResultadoVerificacao] = useState(null)

    const [ocorrencias, setOcorrencias] = useState([])
    const [instituicoes, setInstituicoes] = useState([])
    const [ocorrenciaSelecionadaId, setOcorrenciaSelecionadaId] = useState(null)

    const [buscaTexto, setBuscaTexto] = useState('')
    const [filtroStatus, setFiltroStatus] = useState('TODOS')
    const [filtroPrioridade, setFiltroPrioridade] = useState('TODOS')
    const [filtroMunicipio, setFiltroMunicipio] = useState('TODOS')
    const [filtroViatura, setFiltroViatura] = useState('TODOS')
    const [filtroInstituicao, setFiltroInstituicao] = useState(auditor.instituicaoId || 'TODOS')
    const [filtroOrigem, setFiltroOrigem] = useState('TODOS')
    const [filtroMarcador, setFiltroMarcador] = useState('TODOS')
    const [dataInicio, setDataInicio] = useState('')
    const [dataFim, setDataFim] = useState('')

    useEffect(() => {
        setFiltroInstituicao(auditor.instituicaoId || 'TODOS')
    }, [auditor.instituicaoId])

    async function atualizarConsulta() {
        setCarregando(true)
        setErro('')
        try {
            const dados = await carregarDadosAuditoriaSomenteLeitura({
                limiteOcorrencias: 300,
                instituicaoId: auditor.instituicaoId,
                cargo: auditor.cargo,
            })
            setOcorrencias(dados.ocorrencias || [])
            setInstituicoes(dados.instituicoes || [])
            if (
                dados.ocorrencias?.length > 0 &&
                (!ocorrenciaSelecionadaId || !dados.ocorrencias.some((o) => o.id === ocorrenciaSelecionadaId))
            ) {
                setOcorrenciaSelecionadaId(dados.ocorrencias[0].id)
            } else if (!dados.ocorrencias?.length) {
                setOcorrenciaSelecionadaId(null)
            }
        } catch (e) {
            setErro(e?.message || 'Falha ao carregar dados de auditoria.')
        } finally {
            setCarregando(false)
        }
    }

    useEffect(() => {
        atualizarConsulta()
    }, [auditor.instituicaoId, auditor.cargo])

    const opcoesMunicipio = useMemo(() => {
        return Array.from(
            new Set(ocorrencias.map((o) => o.municipioConsolidado).filter((m) => m && m !== '—'))
        ).sort()
    }, [ocorrencias])

    const opcoesViatura = useMemo(() => {
        return Array.from(
            new Set(ocorrencias.flatMap((o) => o.prefixosConsolidados || []))
        ).sort()
    }, [ocorrencias])

    const opcoesOrigem = useMemo(() => {
        return Array.from(
            new Set(ocorrencias.flatMap((o) => o.origensEventos || []))
        ).sort()
    }, [ocorrencias])

    const ocorrenciasFiltradas = useMemo(() => {
        const termo = buscaTexto.trim().toUpperCase()
        const tsIni = dataInicio ? new Date(`${dataInicio}T00:00:00`).getTime() : null
        const tsFim = dataFim ? new Date(`${dataFim}T23:59:59`).getTime() : null
        const instEfetiva = auditor.instituicaoId || filtroInstituicao

        return ocorrencias.filter((oc) => {
            if (filtroStatus !== 'TODOS' && String(oc.status_ocorrencia || '').toUpperCase() !== filtroStatus) {
                return false
            }
            if (filtroPrioridade !== 'TODOS' && String(oc.prioridade || '').toUpperCase() !== filtroPrioridade) {
                return false
            }
            if (filtroMunicipio !== 'TODOS' && oc.municipioConsolidado !== filtroMunicipio) {
                return false
            }
            if (filtroViatura !== 'TODOS' && !(oc.prefixosConsolidados || []).includes(filtroViatura)) {
                return false
            }
            if (instEfetiva !== 'TODOS' && oc.instituicao_id !== instEfetiva) {
                return false
            }
            if (filtroOrigem !== 'TODOS' && !(oc.origensEventos || []).includes(filtroOrigem)) {
                return false
            }
            if (filtroMarcador === 'IMV' && !oc.protocolo_imv) return false
            if (filtroMarcador === 'QTA_PENDENTE' && !oc.encerrada_com_qta_pendente) return false
            if (filtroMarcador === 'COM_REMANEJAMENTO' && !(oc.remanejamentos || []).length) return false

            if (tsIni || tsFim) {
                const tsOc = oc.criado_em ? new Date(oc.criado_em).getTime() : 0
                if (tsIni && tsOc < tsIni) return false
                if (tsFim && tsOc > tsFim) return false
            }

            if (termo) {
                const alvo = [
                    oc.numero_ocorrencia,
                    oc.motivo,
                    oc.solicitante_nome,
                    oc.nome_paciente,
                    oc.enderecoConsolidado,
                    oc.municipioConsolidado,
                    oc.codigo_j,
                    oc.codigo_qta,
                    ...(oc.prefixosConsolidados || []),
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toUpperCase()
                if (!alvo.includes(termo)) return false
            }

            return true
        })
    }, [
        ocorrencias,
        auditor.instituicaoId,
        buscaTexto,
        filtroStatus,
        filtroPrioridade,
        filtroMunicipio,
        filtroViatura,
        filtroInstituicao,
        filtroOrigem,
        filtroMarcador,
        dataInicio,
        dataFim,
    ])

    const ocorrenciaDetalhe = useMemo(() => {
        return (
            ocorrenciasFiltradas.find((o) => o.id === ocorrenciaSelecionadaId) ||
            ocorrencias.find((o) => o.id === ocorrenciaSelecionadaId) ||
            ocorrenciasFiltradas[0] ||
            null
        )
    }, [ocorrenciasFiltradas, ocorrencias, ocorrenciaSelecionadaId])

    const filtrosResumo = useMemo(() => {
        const partes = []
        if (buscaTexto.trim()) partes.push(`Busca="${buscaTexto.trim()}"`)
        if (filtroStatus !== 'TODOS') partes.push(`Status=${filtroStatus}`)
        if (filtroPrioridade !== 'TODOS') partes.push(`Prioridade=${filtroPrioridade}`)
        if (filtroMunicipio !== 'TODOS') partes.push(`Município=${filtroMunicipio}`)
        if (filtroViatura !== 'TODOS') partes.push(`Viatura=${filtroViatura}`)
        const instEfetiva = auditor.instituicaoId || filtroInstituicao
        if (instEfetiva !== 'TODOS') {
            const instObj = instituicoes.find((i) => i.id === instEfetiva)
            partes.push(`Instituição=${instObj?.sigla || instObj?.nome || instEfetiva}`)
        }
        if (filtroOrigem !== 'TODOS') partes.push(`Origem=${filtroOrigem}`)
        if (filtroMarcador !== 'TODOS') partes.push(`Marcador=${filtroMarcador}`)
        if (dataInicio || dataFim) partes.push(`Período=${dataInicio || 'início'} a ${dataFim || 'hoje'}`)
        return partes.join(' | ') || 'TODAS AS OCORRÊNCIAS'
    }, [
        auditor.instituicaoId,
        instituicoes,
        buscaTexto,
        filtroStatus,
        filtroPrioridade,
        filtroMunicipio,
        filtroViatura,
        filtroInstituicao,
        filtroOrigem,
        filtroMarcador,
        dataInicio,
        dataFim,
    ])

    async function handleGerarPdfAssinado() {
        setGerandoPdf(true)
        setErro('')
        try {
            const selo = await gerarPdfAuditoriaAssinadoServidor({
                ocorrencias: ocorrenciasFiltradas,
                ocorrenciaDetalhe,
                filtrosResumo,
            })
            setSeloPdfGerado(selo)
        } catch (e) {
            setErro(e?.message || 'Falha ao gerar PDF assinado.')
        } finally {
            setGerandoPdf(false)
        }
    }

    async function handleArquivoVerificarPdf(e) {
        const arquivo = e.target.files?.[0]
        e.target.value = ''
        if (!arquivo) return

        setVerificandoPdf(true)
        setErro('')
        try {
            const res = await verificarAutenticidadePdfServidor(arquivo)
            setResultadoVerificacao({
                nomeArquivo: arquivo.name,
                ...res,
            })
        } catch (err) {
            setErro(err?.message || 'Erro ao verificar autenticidade do PDF.')
        } finally {
            setVerificandoPdf(false)
        }
    }

    return (
        <div className="space-y-4">
            <div className="bg-qth-card border border-slate-700 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/70 pb-3">
                    <div className="space-y-0.5 text-xs">
                        <h1 className="text-sm font-extrabold text-qth-orange uppercase flex items-center gap-2">
                            <Lock className="w-4 h-4" />
                            <span>QTH LOGS — AUDITORIA OPERACIONAL (MODO SOMENTE LEITURA)</span>
                        </h1>
                        <p className="text-[11px] text-slate-300">
                            <strong>Gerado por:</strong> {auditor.nome} • <strong>Cargo:</strong> {auditor.cargo} •{' '}
                            <strong>Matrícula:</strong> {auditor.matricula} • <strong>E-mail:</strong> {auditor.email}
                        </p>
                        <p className="text-[11px] text-slate-400">
                            <strong>Filtros:</strong> {filtrosResumo} • <strong>Registros:</strong>{' '}
                            {ocorrenciasFiltradas.length}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            ref={inputVerificarPdfRef}
                            type="file"
                            accept="application/pdf,.pdf"
                            onChange={handleArquivoVerificarPdf}
                            className="hidden"
                        />

                        <button
                            type="button"
                            onClick={atualizarConsulta}
                            disabled={carregando}
                            className="bg-slate-800 hover:bg-slate-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} />
                            <span>ATUALIZAR</span>
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                exportarAuditoriaCsv({
                                    ocorrencias: ocorrenciasFiltradas,
                                    auditor,
                                    filtrosResumo,
                                })
                            }
                            className="bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5" />
                            <span>CSV</span>
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                exportarAuditoriaExcel({
                                    ocorrencias: ocorrenciasFiltradas,
                                    auditor,
                                    filtrosResumo,
                                })
                            }
                            className="bg-emerald-700 hover:bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span>EXCEL</span>
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                exportarAuditoriaWord({
                                    ocorrencias: ocorrenciasFiltradas,
                                    auditor,
                                    filtrosResumo,
                                })
                            }
                            className="bg-sky-700 hover:bg-sky-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                            <FileText className="w-3.5 h-3.5" />
                            <span>WORD</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => inputVerificarPdfRef.current?.click()}
                            disabled={verificandoPdf}
                            className="bg-slate-800 hover:bg-slate-700 border border-slate-600 text-emerald-300 font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>{verificandoPdf ? 'VERIFICANDO...' : 'VERIFICAR PDF'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleGerarPdfAssinado}
                            disabled={gerandoPdf}
                            className="bg-qth-orange hover:bg-orange-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{gerandoPdf ? 'SELANDO PDF...' : 'GERAR PDF ASSINADO'}</span>
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                    <div className="lg:col-span-2 relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                        <input
                            type="text"
                            value={buscaTexto}
                            onChange={(e) => setBuscaTexto(e.target.value)}
                            placeholder="Buscar por Nº OC, motivo, paciente, viatura, endereço, J/QTA..."
                            className="w-full bg-qth-bg border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs text-white"
                        />
                    </div>

                    <select
                        value={filtroStatus}
                        onChange={(e) => setFiltroStatus(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    >
                        <option value="TODOS">STATUS: TODOS</option>
                        <option value="PENDENTE">PENDENTE</option>
                        <option value="DESPACHADA">DESPACHADA</option>
                        <option value="EM_ATENDIMENTO">EM ATENDIMENTO</option>
                        <option value="FINALIZADA">FINALIZADA</option>
                        <option value="CANCELADA">CANCELADA</option>
                    </select>

                    <select
                        value={filtroPrioridade}
                        onChange={(e) => setFiltroPrioridade(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    >
                        <option value="TODOS">PRIORIDADE: TODAS</option>
                        <option value="ALTA">ALTA</option>
                        <option value="MEDIA">MÉDIA</option>
                        <option value="BAIXA">BAIXA</option>
                    </select>

                    <select
                        value={filtroMunicipio}
                        onChange={(e) => setFiltroMunicipio(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    >
                        <option value="TODOS">MUNICÍPIO: TODOS</option>
                        {opcoesMunicipio.map((m) => (
                            <option key={m} value={m}>
                                {m}
                            </option>
                        ))}
                    </select>

                    <select
                        value={filtroViatura}
                        onChange={(e) => setFiltroViatura(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    >
                        <option value="TODOS">VIATURA: TODAS</option>
                        {opcoesViatura.map((v) => (
                            <option key={v} value={v}>
                                {v}
                            </option>
                        ))}
                    </select>

                    <select
                        value={auditor.instituicaoId || filtroInstituicao}
                        disabled={Boolean(auditor.instituicaoId)}
                        onChange={(e) => setFiltroInstituicao(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white disabled:opacity-75"
                    >
                        {!auditor.instituicaoId && <option value="TODOS">INSTITUIÇÃO: TODAS</option>}
                        {instituicoes.map((inst) => (
                            <option key={inst.id} value={inst.id}>
                                {inst.sigla || inst.nome}
                            </option>
                        ))}
                    </select>

                    <select
                        value={filtroOrigem}
                        onChange={(e) => setFiltroOrigem(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    >
                        <option value="TODOS">ORIGEM EVENTO: TODAS</option>
                        {opcoesOrigem.map((orig) => (
                            <option key={orig} value={orig}>
                                {orig}
                            </option>
                        ))}
                    </select>

                    <select
                        value={filtroMarcador}
                        onChange={(e) => setFiltroMarcador(e.target.value)}
                        className="bg-qth-bg border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    >
                        <option value="TODOS">MARCADOR: TODOS</option>
                        <option value="IMV">PROTOCOLO IMV</option>
                        <option value="QTA_PENDENTE">QTA PENDENTE</option>
                        <option value="COM_REMANEJAMENTO">COM REMANEJAMENTO</option>
                    </select>

                    <div className="grid grid-cols-2 gap-1.5">
                        <input
                            type="date"
                            value={dataInicio}
                            onChange={(e) => setDataInicio(e.target.value)}
                            className="bg-qth-bg border border-slate-700 rounded-lg px-2 py-2 text-[11px] text-white"
                            title="Data inicial"
                        />
                        <input
                            type="date"
                            value={dataFim}
                            onChange={(e) => setDataFim(e.target.value)}
                            className="bg-qth-bg border border-slate-700 rounded-lg px-2 py-2 text-[11px] text-white"
                            title="Data final"
                        />
                    </div>
                </div>
            </div>

            {seloPdfGerado && (
                <div className="bg-emerald-950/60 border border-emerald-500/50 rounded-xl p-3 text-xs text-emerald-100 space-y-1">
                    <div className="font-extrabold uppercase flex items-center gap-1.5 text-emerald-300">
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                            PDF Selado em Servidor • Código: {seloPdfGerado.codigo} • Algoritmo: {seloPdfGerado.algoritmo}
                        </span>
                    </div>
                    <p className="font-mono text-[11px] break-all">
                        <strong>SHA-256 Arquivo:</strong> {seloPdfGerado.sha256}
                    </p>
                    <p className="font-mono text-[10px] text-emerald-200/80 break-all">
                        <strong>Assinatura Digital:</strong> {seloPdfGerado.assinatura}
                    </p>
                </div>
            )}

            {resultadoVerificacao && (
                <div
                    className={`border rounded-xl p-3 text-xs space-y-1 ${resultadoVerificacao.autentico
                            ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-100'
                            : 'bg-qth-red/20 border-red-500/60 text-red-200'
                        }`}
                >
                    <div className="font-extrabold uppercase flex items-center gap-1.5">
                        {resultadoVerificacao.autentico ? (
                            <>
                                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                                <span>ARQUIVO AUTÊNTICO E ÍNTEGRO ({resultadoVerificacao.nomeArquivo})</span>
                            </>
                        ) : (
                            <>
                                <AlertTriangle className="w-4 h-4 text-red-300" />
                                <span>
                                    ARQUIVO ADULTERADO OU NÃO REGISTRADO NO SERVIDOR ({resultadoVerificacao.nomeArquivo})
                                </span>
                            </>
                        )}
                    </div>
                    <p className="font-mono text-[11px] break-all">
                        <strong>SHA-256 Calculado do Arquivo:</strong> {resultadoVerificacao.sha256Local}
                    </p>
                    {resultadoVerificacao.registro?.detalhes && (
                        <p className="text-[11px]">
                            <strong>Emissão Original:</strong> {resultadoVerificacao.registro.detalhes.auditor_nome} (
                            {resultadoVerificacao.registro.detalhes.auditor_cargo}) • Código:{' '}
                            {resultadoVerificacao.registro.detalhes.codigo_verificacao}
                        </p>
                    )}
                </div>
            )}

            {erro && (
                <div className="bg-qth-red/20 border border-red-500/50 text-red-200 text-xs p-3 rounded-xl">
                    {erro}
                </div>
            )}

            <div className="bg-qth-card border border-slate-700 rounded-2xl overflow-hidden">
                <div className="px-4 py-2.5 bg-qth-bg/70 border-b border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-white uppercase">
                        Tabela de Ocorrências Auditadas ({ocorrenciasFiltradas.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                        Clique em uma linha para inspecionar o fluxo cronológico abaixo
                    </span>
                </div>

                {carregando ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        Carregando registros em modo somente leitura...
                    </div>
                ) : ocorrenciasFiltradas.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        Nenhuma ocorrência encontrada para os filtros selecionados.
                    </div>
                ) : (
                    <div className="overflow-x-auto max-h-[42vh]">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="bg-qth-bg/90 text-slate-300 border-b border-slate-700 text-[11px] uppercase">
                                    <th className="py-2.5 px-3 font-bold">Nº OC</th>
                                    <th className="py-2.5 px-3 font-bold">Abertura</th>
                                    <th className="py-2.5 px-3 font-bold">Status</th>
                                    <th className="py-2.5 px-3 font-bold">Prioridade</th>
                                    <th className="py-2.5 px-3 font-bold">Município</th>
                                    <th className="py-2.5 px-3 font-bold">Viaturas</th>
                                    <th className="py-2.5 px-3 font-bold">Motivo</th>
                                    <th className="py-2.5 px-3 font-bold">J / QTA</th>
                                    <th className="py-2.5 px-3 font-bold text-right">Fluxo</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800">
                                {ocorrenciasFiltradas.map((oc) => {
                                    const selecionada = ocorrenciaDetalhe?.id === oc.id
                                    return (
                                        <tr
                                            key={oc.id}
                                            onClick={() => setOcorrenciaSelecionadaId(oc.id)}
                                            className={`transition-colors cursor-pointer uppercase ${selecionada
                                                    ? 'bg-slate-800/90 text-white'
                                                    : 'hover:bg-slate-800/40 text-slate-200'
                                                }`}
                                        >
                                            <td className="py-2 px-3 font-extrabold text-qth-orange whitespace-nowrap">
                                                #{oc.numero_ocorrencia || 'S/N'}
                                            </td>
                                            <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                                                {oc.criadoEmFormatado}
                                            </td>
                                            <td className="py-2 px-3 whitespace-nowrap">
                                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-qth-bg text-white border border-slate-700">
                                                    {oc.status_ocorrencia}
                                                </span>
                                            </td>
                                            <td className="py-2 px-3 whitespace-nowrap">{oc.prioridade || '—'}</td>
                                            <td className="py-2 px-3 whitespace-nowrap">{oc.municipioConsolidado}</td>
                                            <td className="py-2 px-3 whitespace-nowrap">
                                                {(oc.prefixosConsolidados || []).join(', ') || '—'}
                                            </td>
                                            <td className="py-2 px-3">{oc.motivo || '—'}</td>
                                            <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                                                {oc.codigo_j || '—'} / {oc.codigo_qta || '—'}
                                            </td>
                                            <td className="py-2 px-3 text-right whitespace-nowrap">
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300">
                                                    <Eye className="w-3.5 h-3.5" />
                                                    <span>{oc.linhaDoTempo?.length || 0}</span>
                                                </span>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <div className="bg-qth-card border border-slate-700 rounded-2xl p-4 space-y-3">
                {!ocorrenciaDetalhe ? (
                    <p className="text-xs text-slate-400">
                        Selecione uma ocorrência na tabela acima para inspecionar o fluxo cronológico.
                    </p>
                ) : (
                    <>
                        <div className="border-b border-slate-700 pb-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h2 className="text-sm font-extrabold text-white uppercase">
                                    OCORRÊNCIA #{ocorrenciaDetalhe.numero_ocorrencia || 'S/N'}
                                </h2>
                                <span className="text-[11px] font-mono text-slate-400 uppercase">
                                    ABERTURA: {ocorrenciaDetalhe.criadoEmFormatado}
                                </span>
                            </div>
                            <p className="text-xs text-slate-200 uppercase">
                                <strong>MOTIVO:</strong> {ocorrenciaDetalhe.motivo || '—'} • <strong>PRIORIDADE:</strong>{' '}
                                {ocorrenciaDetalhe.prioridade || '—'} • <strong>STATUS:</strong>{' '}
                                {ocorrenciaDetalhe.status_ocorrencia}
                            </p>
                            <p className="text-[11px] text-slate-300 uppercase">
                                <strong>LOCAL/ROTA:</strong> {ocorrenciaDetalhe.enderecoConsolidado}
                            </p>
                            <p className="text-[11px] text-slate-300 uppercase">
                                <strong>CÓDIGO J:</strong> {ocorrenciaDetalhe.codigo_j || '—'} •{' '}
                                <strong>CÓDIGO QTA:</strong> {ocorrenciaDetalhe.codigo_qta || '—'} •{' '}
                                <strong>VÍTIMAS:</strong> {ocorrenciaDetalhe.numero_vitimas ?? 1}
                            </p>
                        </div>

                        <div className="space-y-2">
                            <h3 className="text-xs font-extrabold text-qth-orange uppercase flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5" />
                                <span>
                                    LINHA DO TEMPO CRONOLÓGICA DO FLUXO ({ocorrenciaDetalhe.linhaDoTempo?.length || 0})
                                </span>
                            </h3>

                            {(ocorrenciaDetalhe.linhaDoTempo || []).length === 0 ? (
                                <p className="text-xs text-slate-400">
                                    Nenhum evento registrado no fluxo desta ocorrência.
                                </p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead>
                                            <tr className="bg-qth-bg/80 text-slate-300 border-b border-slate-700 text-[11px] uppercase">
                                                <th className="py-2 px-3 font-bold">Data/Hora</th>
                                                <th className="py-2 px-3 font-bold">Categoria / Origem</th>
                                                <th className="py-2 px-3 font-bold">Responsável/Autor</th>
                                                <th className="py-2 px-3 font-bold">Descrição do Evento</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800">
                                            {ocorrenciaDetalhe.linhaDoTempo.map((ev, idx) => (
                                                <tr key={`${ev.timestamp}-${idx}`} className="hover:bg-slate-800/40">
                                                    <td className="py-2 px-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                                                        {ev.timestampFormatado}
                                                    </td>
                                                    <td className="py-2 px-3 text-[11px] font-bold text-qth-orange uppercase whitespace-nowrap">
                                                        {ev.categoria} • {ev.origem}
                                                    </td>
                                                    <td className="py-2 px-3 text-[11px] text-slate-300 uppercase whitespace-nowrap">
                                                        {ev.autor}
                                                    </td>
                                                    <td className="py-2 px-3 text-xs text-white">{ev.descricao}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>

                        <div className="border-t border-slate-700/80 pt-2.5 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
                            <span>
                                DOCUMENTO EM MODO SOMENTE LEITURA • RESPONSÁVEL: <strong>{auditor.nome}</strong> (
                                {auditor.cargo})
                            </span>
                            <span>E-MAIL: {auditor.email}</span>
                        </div>
                    </>
                )}
            </div>
        </div>
    )
}
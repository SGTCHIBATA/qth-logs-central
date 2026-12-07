import { useState, useEffect, useMemo } from 'react'
import { Compass, Navigation, Loader2, MapPin, Crosshair } from 'lucide-react'
import {
    NOME_PARA_UF,
    normalizarSemAcento,
    extrairLatLngDeTexto,
    construirUrlRota,
} from '../utils/painelCentralHelpers'

export function analisarEnderecoParaGeo(dados) {
    if (!dados) return { podeGerar: false, tentativas: [] }

    const isTransf = (dados.tipo_atendimento || '').toUpperCase() === 'TRANSFERÊNCIA'
    if (isTransf) {
        const inst = (dados.origem_instituicao || '').trim()
        const rua = (dados.origem_rua || '').trim()
        const num = (dados.origem_numero || '').trim()
        const bairro = (dados.origem_bairro || '').trim()
        const uf = (dados.origem_uf || '').trim().toUpperCase()
        const cidade = (dados.origem_cidade || '').trim()

        const podeGerar = Boolean((inst || rua) && uf && cidade)
        const tentativas = podeGerar
            ? [
                  [inst, [rua, num].filter(Boolean).join(', '), bairro, cidade, uf, 'Brasil']
                      .filter(Boolean)
                      .join(', '),
                  [[rua, num].filter(Boolean).join(', '), cidade, uf, 'Brasil']
                      .filter(Boolean)
                      .join(', '),
                  [rua || inst, cidade, uf, 'Brasil'].filter(Boolean).join(', '),
                  [cidade, uf, 'Brasil'].filter(Boolean).join(', '),
              ].filter((item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx)
            : []

        return { podeGerar, tentativas }
    }

    if (dados.tipo_via === 'Rodovia/Rural') {
        const jurisd = (dados.rodovia_jurisdicao || '').trim().toUpperCase()
        const cod = (dados.rodovia_codigo || '').trim().toUpperCase()
        const km = (dados.rodovia_km || '').trim()
        const uf = (dados.rodovia_uf || '').trim().toUpperCase()
        const cidade = (dados.rodovia_cidade || '').trim()

        const rodSigla =
            jurisd && cod ? `${jurisd}-${cod}` : jurisd || cod
        const podeGerar = Boolean(rodSigla && uf && cidade)
        const tentativas = podeGerar
            ? [
                  [rodSigla, km ? `km ${km}` : '', cidade, uf, 'Brasil']
                      .filter(Boolean)
                      .join(', '),
                  [rodSigla, cidade, uf, 'Brasil'].filter(Boolean).join(', '),
                  [cidade, uf, 'Brasil'].filter(Boolean).join(', '),
              ].filter((item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx)
            : []

        return { podeGerar, tentativas }
    }

    const via1 = (dados.via1 || '').trim()
    const via2 = (dados.via2 || '').trim()
    const num = (dados.numero_end || '').trim()
    const bairro = (dados.bairro || '').trim()
    const uf = (dados.estado || '').trim().toUpperCase()
    const cidade = (dados.cidade_urb || '').trim()

    const podeGerar = Boolean((via1 || via2) && uf && cidade)
    if (!podeGerar) return { podeGerar: false, tentativas: [] }

    const brutoTentativas = []
    if (via1 && via2) {
        brutoTentativas.push([`${via1} & ${via2}`, bairro, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
        brutoTentativas.push([`${via1} com ${via2}`, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
        brutoTentativas.push([[via1, num].filter(Boolean).join(', '), cidade, uf, 'Brasil'].filter(Boolean).join(', '))
        brutoTentativas.push([via1, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
        brutoTentativas.push([via2, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
    } else {
        const viaUnica = via1 || via2
        if (num) {
            brutoTentativas.push([`${viaUnica}, ${num}`, bairro, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
            brutoTentativas.push([`${viaUnica}, ${num}`, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
        }
        brutoTentativas.push([viaUnica, bairro, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
        brutoTentativas.push([viaUnica, cidade, uf, 'Brasil'].filter(Boolean).join(', '))
    }
    brutoTentativas.push([cidade, uf, 'Brasil'].filter(Boolean).join(', '))

    const tentativas = brutoTentativas.filter(
        (item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx
    )

    return { podeGerar, tentativas }
}

async function consultarNominatimPorTexto(consultaTexto) {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
        consultaTexto
    )}`
    const resp = await fetch(url, {
        headers: { Accept: 'application/json' },
    })
    if (!resp.ok) return null
    const lista = await resp.json()
    if (!Array.isArray(lista) || lista.length === 0) return null
    const latNum = Number(lista[0].lat)
    const lngNum = Number(lista[0].lon)
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null
    return { latNum, lngNum }
}

export function BotaoGerarCoordenadasEndereco({
    dados,
    setDados,
    desabilitado = false,
    fullWidth = false,
    onResultado,
}) {
    const [gerando, setGerando] = useState(false)
    const analise = useMemo(() => analisarEnderecoParaGeo(dados), [dados])
    const coordsDoLink = useMemo(
        () => extrairLatLngDeTexto(dados?.link_localizacao || ''),
        [dados?.link_localizacao]
    )

    async function handleGerar() {
        if (desabilitado || gerando) return

        if (coordsDoLink) {
            const coordLinkFmt = `${Number(coordsDoLink.lat).toFixed(6)}, ${Number(
                coordsDoLink.lng
            ).toFixed(6)}`
            setDados((prev) => ({
                ...prev,
                coordenadas: coordLinkFmt,
                latitude: Number(coordsDoLink.lat),
                longitude: Number(coordsDoLink.lng),
            }))
            onResultado?.(
                `Coordenadas mantidas a partir do link de localização (prioridade sobre o endereço): ${coordLinkFmt}`
            )
            return
        }

        if (!analise.podeGerar) {
            onResultado?.(
                'Preencha ao menos Via 1 ou Via 2, UF e Cidade antes de gerar coordenadas.'
            )
            return
        }

        setGerando(true)
        onResultado?.('')
        try {
            let encontrado = null
            let nivelUsado = ''

            for (let i = 0; i < analise.tentativas.length; i++) {
                const res = await consultarNominatimPorTexto(analise.tentativas[i])
                if (res) {
                    encontrado = res
                    nivelUsado =
                        i === analise.tentativas.length - 1
                            ? 'município/UF (fallback)'
                            : 'endereço informado'
                    break
                }
            }

            if (!encontrado) {
                onResultado?.(
                    'Não foi possível localizar coordenadas para este endereço. Você pode preencher manualmente ou prosseguir sem coordenadas.'
                )
                return
            }

            const latFix = Number(encontrado.latNum.toFixed(6))
            const lngFix = Number(encontrado.lngNum.toFixed(6))
            const coordFormatada = `${latFix.toFixed(6)}, ${lngFix.toFixed(6)}`

            setDados((prev) => ({
                ...prev,
                coordenadas: coordFormatada,
                latitude: latFix,
                longitude: lngFix,
            }))
            onResultado?.(`Coordenadas geradas (${nivelUsado}): ${coordFormatada}`)
        } catch {
            onResultado?.('Erro de rede ao gerar coordenadas pelo endereço.')
        } finally {
            setGerando(false)
        }
    }

    return (
        <button
            type="button"
            disabled={desabilitado || gerando || !analise.podeGerar}
            onClick={handleGerar}
            title={
                analise.podeGerar
                    ? 'Gerar latitude e longitude a partir do endereço digitado'
                    : 'Preencha ao menos Via 1 ou Via 2, UF e Cidade'
            }
            className={`${
                fullWidth ? 'w-full justify-center py-2.5' : 'px-3 py-1.5'
            } bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold rounded-lg text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors`}
        >
            {gerando ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
                <Crosshair className="w-3.5 h-3.5" />
            )}
            {gerando ? 'GERANDO COORDENADAS...' : 'GERAR COORDENADAS'}
        </button>
    )
}

export default function BlocoLocalizacaoRapida({
    dados,
    setDados,
    desabilitado = false,
    resetKey = '',
}) {
    const [buscando, setBuscando] = useState(false)
    const [aviso, setAviso] = useState('')

    useEffect(() => {
        setAviso('')
    }, [resetKey, dados?.tipo_via])

    async function executarPreenchimentoPorGeo() {
        setAviso('')
        const linkStr = (dados.link_localizacao || '').trim()
        const coordStr = (dados.coordenadas || '').trim()

        if (!coordStr && !linkStr) {
            setAviso('Informe coordenadas ou cole um link de localização primeiro.')
            return
        }

        const extraido = extrairLatLngDeTexto(linkStr) || extrairLatLngDeTexto(coordStr)
        if (!extraido) {
            setAviso(
                'Link encurtado ou sem coordenadas explícitas na URL: o link ficou salvo e o botão de rota usará o link diretamente.'
            )
            return
        }

        const coordFormatada = `${Number(extraido.lat).toFixed(6)}, ${Number(
            extraido.lng
        ).toFixed(6)}`
        setDados((prev) => ({
            ...prev,
            coordenadas: coordFormatada,
            latitude: Number(extraido.lat),
            longitude: Number(extraido.lng),
        }))

        setBuscando(true)
        try {
            const resp = await fetch(
                `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${extraido.lat}&lon=${extraido.lng}&accept-language=pt-BR`,
                { headers: { Accept: 'application/json' } }
            )
            if (!resp.ok) throw new Error('Falha na consulta')
            const json = await resp.json()
            const addr = json?.address || {}

            const ufDetectada =
                NOME_PARA_UF[normalizarSemAcento(addr.state)] ||
                (addr['ISO3166-2-lvl4'] || '').split('-')[1]?.toUpperCase() ||
                ''
            const cidadeDetectada = (
                addr.city ||
                addr.town ||
                addr.village ||
                addr.municipality ||
                ''
            ).toUpperCase()
            const viaDetectada = (addr.road || addr.pedestrian || addr.highway || '').toUpperCase()
            const numeroDetectado = (addr.house_number || '').toUpperCase()
            const bairroDetectado = (
                addr.suburb ||
                addr.neighbourhood ||
                addr.quarter ||
                addr.city_district ||
                ''
            ).toUpperCase()
            const refDetectada = (
                addr.amenity ||
                addr.building ||
                addr.shop ||
                addr.hamlet ||
                ''
            ).toUpperCase()

            const camposFaltantes = []

            if (dados.tipo_via === 'Rodovia/Rural') {
                const matchRod = viaDetectada.match(
                    /\b(BR|PR|SP|SC|RS|MS|MT|GO|MG|RJ|BA|PE|CE|PA)\s*-?\s*(\d{2,3})\b/
                )
                const jurisdicao = matchRod ? matchRod[1] : ''
                const codigo = matchRod ? matchRod[2] : ''
                if (!jurisdicao && !codigo) camposFaltantes.push('Prefixo/Código da Rodovia')
                camposFaltantes.push('Marco KM')
                if (!cidadeDetectada) camposFaltantes.push('Município')

                setDados((prev) => ({
                    ...prev,
                    coordenadas: coordFormatada,
                    latitude: Number(extraido.lat),
                    longitude: Number(extraido.lng),
                    rodovia_jurisdicao: jurisdicao || prev.rodovia_jurisdicao,
                    rodovia_codigo: codigo || prev.rodovia_codigo,
                    rodovia_uf: ufDetectada || prev.rodovia_uf,
                    rodovia_cidade: cidadeDetectada || prev.rodovia_cidade,
                    ponto_referencia:
                        prev.ponto_referencia ||
                        refDetectada ||
                        (!matchRod && viaDetectada ? viaDetectada : ''),
                }))
            } else {
                if (!viaDetectada) camposFaltantes.push('Via 1')
                if (!numeroDetectado) camposFaltantes.push('Número')
                if (!bairroDetectado) camposFaltantes.push('Bairro')
                if (!cidadeDetectada) camposFaltantes.push('Cidade')

                setDados((prev) => ({
                    ...prev,
                    coordenadas: coordFormatada,
                    latitude: Number(extraido.lat),
                    longitude: Number(extraido.lng),
                    via1: viaDetectada || prev.via1,
                    numero_end: numeroDetectado || prev.numero_end,
                    bairro: bairroDetectado || prev.bairro,
                    estado: ufDetectada || prev.estado,
                    cidade_urb: cidadeDetectada || prev.cidade_urb,
                    ponto_referencia: prev.ponto_referencia || refDetectada,
                }))
            }

            if (camposFaltantes.length > 0) {
                setAviso(
                    `Endereço aproximado preenchido (${coordFormatada}). Campos sem dado exato (${camposFaltantes.join(', ')}) usarão as coordenadas GPS diretamente na rota.`
                )
            } else {
                setAviso(`Endereço aproximado preenchido com sucesso a partir de ${coordFormatada}.`)
            }
        } catch {
            setAviso(
                `Coordenadas (${coordFormatada}) salvas. Não foi possível consultar o endereço aproximado agora, mas o botão de rota já navega direto pelas coordenadas.`
            )
        } finally {
            setBuscando(false)
        }
    }

    const urlRotaPreview = construirUrlRota(dados)
    const temEntradaGeo = Boolean(
        (dados.coordenadas || '').trim() || (dados.link_localizacao || '').trim()
    )

    return (
        <div className="bg-sky-950/30 border-2 border-dashed border-sky-500/60 rounded-xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-sky-300 uppercase flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-sky-400" />
                    Localização Rápida (Coordenadas GPS / Link WhatsApp)
                </span>

                <div className="flex flex-wrap items-center gap-2">
                    {urlRotaPreview && (
                        <a
                            href={urlRotaPreview}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="bg-qth-blue hover:bg-blue-700 text-white font-bold px-2.5 py-1.5 rounded-lg text-[11px] flex items-center gap-1 transition-colors"
                        >
                            <Navigation className="w-3.5 h-3.5" />
                            ABRIR ROTA / GPS
                        </a>
                    )}

                    <button
                        type="button"
                        disabled={desabilitado || buscando || !temEntradaGeo}
                        onClick={executarPreenchimentoPorGeo}
                        className="bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-extrabold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                        {buscando ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <MapPin className="w-3.5 h-3.5" />
                        )}
                        {buscando ? 'BUSCANDO ENDEREÇO...' : 'PREENCHER ENDEREÇO'}
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <div>
                    <label className="block text-[10px] font-bold text-sky-200 mb-1 uppercase">
                        Coordenadas (Latitude, Longitude)
                    </label>
                    <input
                        type="text"
                        disabled={desabilitado}
                        placeholder="EX: -23.550520, -46.633308"
                        value={dados.coordenadas || ''}
                        onChange={(e) => {
                            const val = e.target.value
                            const parsed = extrairLatLngDeTexto(val)
                            setDados({
                                ...dados,
                                coordenadas: val,
                                latitude: parsed ? parsed.lat : null,
                                longitude: parsed ? parsed.lng : null,
                            })
                        }}
                        className="w-full bg-slate-950/90 border border-sky-500/60 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-sky-100 placeholder-sky-500/60 focus:outline-none focus:border-sky-300 disabled:opacity-60"
                    />
                </div>

                <div>
                    <label className="block text-[10px] font-bold text-sky-200 mb-1 uppercase">
                        Link de Localização (Google Maps / Waze / WhatsApp)
                    </label>
                    <input
                        type="text"
                        disabled={desabilitado}
                        placeholder="COLE AQUI O LINK ENVIADO PELO SOLICITANTE"
                        value={dados.link_localizacao || ''}
                        onChange={(e) => {
                            const val = e.target.value
                            const parsed = extrairLatLngDeTexto(val)
                            if (parsed) {
                                const coordFmt = `${Number(parsed.lat).toFixed(6)}, ${Number(
                                    parsed.lng
                                ).toFixed(6)}`
                                setDados({
                                    ...dados,
                                    link_localizacao: val,
                                    coordenadas: coordFmt,
                                    latitude: Number(parsed.lat),
                                    longitude: Number(parsed.lng),
                                })
                                setAviso(`Coordenadas extraídas automaticamente do link: ${coordFmt}`)
                            } else {
                                setDados({
                                    ...dados,
                                    link_localizacao: val,
                                })
                                if (val.trim()) {
                                    setAviso(
                                        'Link sem coordenadas explícitas na URL: você pode gerar as coordenadas pelo endereço acima ou usar o link direto na rota.'
                                    )
                                } else {
                                    setAviso('')
                                }
                            }
                        }}
                        className="w-full bg-slate-950/90 border border-sky-500/60 rounded-lg px-3 py-2 text-xs font-semibold text-sky-100 placeholder-sky-500/60 focus:outline-none focus:border-sky-300 disabled:opacity-60"
                    />
                </div>
            </div>

            {aviso && (
                <p className="text-[11px] text-sky-200 bg-sky-900/40 border border-sky-500/40 px-2.5 py-1.5 rounded-lg">
                    {aviso}
                </p>
            )}
        </div>
    )
}
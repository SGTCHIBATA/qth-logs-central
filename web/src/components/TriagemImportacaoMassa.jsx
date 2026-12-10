import React, { useEffect, useMemo, useState } from 'react'
import {
  obterConfigTriagemEscopo,
  revalidarItemTriagem,
  salvarItemTriagemNoBanco,
} from '../utils/triagemImportacaoMassa'

function formatarValorCampoParaInput(valor, tipo) {
  if (tipo === 'booleano') {
    if (typeof valor === 'boolean') return valor ? 'SIM' : 'NÃO'
    const s = String(valor ?? '').trim().toUpperCase()
    if (['SIM', 'S', 'TRUE', '1', 'ATIVO', 'ATIVA'].includes(s)) return 'SIM'
    if (['NAO', 'NÃO', 'N', 'FALSE', '0', 'INATIVO', 'INATIVA'].includes(s)) return 'NÃO'
    return ''
  }
  if (tipo === 'lista_municipios') {
    if (Array.isArray(valor)) return valor.join(', ')
    return String(valor ?? '')
  }
  return valor == null ? '' : String(valor)
}

export default function TriagemImportacaoMassa({
  escopo,
  itens = [],
  perfil = null,
  instituicaoIdContexto = null,
  opcoesInstituicoes = [],
  opcoesRegionais = [],
  onItemSalvo = null,
  onAlterarItens = null,
  onPersistirRegistro = null,
  onFechar = null,
  tituloCustomizado = null,
  className = '',
}) {
  const cfg = useMemo(() => obterConfigTriagemEscopo(escopo), [escopo])

  const [fila, setFila] = useState(() => Array.isArray(itens) ? itens : [])
  const [salvandoId, setSalvandoId] = useState(null)

  useEffect(() => {
    setFila(Array.isArray(itens) ? itens : [])
  }, [itens])

  const atualizarFila = (novaFila) => {
    setFila(novaFila)
    if (typeof onAlterarItens === 'function') {
      onAlterarItens(novaFila)
    }
  }

  const handleCampoChange = (idTriagem, campoChave, novoValor) => {
    const instEfetiva = instituicaoIdContexto || perfil?.instituicao_id || null

    const atualizada = fila.map((item) => {
      if (item.idTriagem !== idTriagem) return item

      const dadosAtualizados = {
        ...(item.dados || {}),
        [campoChave]: novoValor,
      }

      if (campoChave === 'estado' && cfg.escopo === 'frota') {
        dadosAtualizados.base_uf = novoValor
      }
      if (campoChave === 'cidade' && cfg.escopo === 'frota') {
        dadosAtualizados.base_cidade = novoValor
      }

      const reval = revalidarItemTriagem({
        escopo: cfg.escopo,
        dados: dadosAtualizados,
        instituicaoIdContexto: instEfetiva,
      })

      return {
        ...item,
        dados: dadosAtualizados,
        pendencias: reval.pendencias,
        pendenciasPorCampo: reval.pendenciasPorCampo,
        valido: reval.valido,
        erroPersistencia: null,
      }
    })

    atualizarFila(atualizada)
  }

  const handleSalvarItem = async (idTriagem) => {
    const alvo = fila.find((i) => i.idTriagem === idTriagem)
    if (!alvo || salvandoId) return

    const instEfetiva = instituicaoIdContexto || perfil?.instituicao_id || null
    setSalvandoId(idTriagem)

    try {
      const resultado = await salvarItemTriagemNoBanco({
        item: alvo,
        perfil,
        instituicaoIdContexto: instEfetiva,
        onPersistirRegistro,
      })

      if (!resultado.ok) {
        const atualizadaErro = fila.map((i) =>
          i.idTriagem === idTriagem
            ? {
                ...i,
                valido: resultado.valido,
                pendencias: resultado.pendencias || i.pendencias,
                pendenciasPorCampo: resultado.pendenciasPorCampo || i.pendenciasPorCampo,
                erroPersistencia: resultado.erro || 'Não foi possível salvar o registro.',
              }
            : i
        )
        atualizarFila(atualizadaErro)
        return
      }

      const restante = fila.filter((i) => i.idTriagem !== idTriagem)
      atualizarFila(restante)

      if (typeof onItemSalvo === 'function') {
        onItemSalvo({
          item: alvo,
          registro: resultado.registro,
          restantes: restante.length,
        })
      }
    } catch (err) {
      const atualizadaExcecao = fila.map((i) =>
        i.idTriagem === idTriagem
          ? {
              ...i,
              erroPersistencia: err?.message || 'Erro inesperado ao salvar no banco.',
            }
          : i
      )
      atualizarFila(atualizadaExcecao)
    } finally {
      setSalvandoId(null)
    }
  }

  const handleDescartarItem = (idTriagem) => {
    const restante = fila.filter((i) => i.idTriagem !== idTriagem)
    atualizarFila(restante)
  }

  const renderControleCampo = (item, campo) => {
    const valorAtual = formatarValorCampoParaInput(item.dados?.[campo.chave], campo.tipo)
    const errosDoCampo = item.pendenciasPorCampo?.[campo.chave] || []
    const temErro = errosDoCampo.length > 0

    const estiloInput = {
      width: '100%',
      padding: '6px 8px',
      borderRadius: '6px',
      border: temErro ? '1px solid #dc2626' : '1px solid #cbd5e1',
      backgroundColor: temErro ? '#fef2f2' : '#ffffff',
      color: '#0f172a',
      fontSize: '12px',
      boxSizing: 'border-box',
    }

    if (campo.chave === 'instituicao_id' && Array.isArray(opcoesInstituicoes) && opcoesInstituicoes.length > 0) {
      return (
        <select
          value={valorAtual}
          onChange={(e) => handleCampoChange(item.idTriagem, campo.chave, e.target.value)}
          style={estiloInput}
        >
          <option value="">Selecione a instituição...</option>
          {opcoesInstituicoes.map((opt) => (
            <option key={opt.id ?? opt.value} value={opt.id ?? opt.value}>
              {opt.rotulo || opt.nome || opt.sigla || opt.id}
            </option>
          ))}
        </select>
      )
    }

    if (campo.chave === 'regional_saude_id' && Array.isArray(opcoesRegionais) && opcoesRegionais.length > 0) {
      return (
        <select
          value={valorAtual}
          onChange={(e) => handleCampoChange(item.idTriagem, campo.chave, e.target.value)}
          style={estiloInput}
        >
          <option value="">Sem regional vinculada</option>
          {opcoesRegionais.map((opt) => (
            <option key={opt.id ?? opt.value} value={opt.id ?? opt.value}>
              {opt.rotulo || opt.nome || opt.id}
            </option>
          ))}
        </select>
      )
    }

    if (campo.tipo === 'booleano') {
      return (
        <select
          value={valorAtual}
          onChange={(e) => handleCampoChange(item.idTriagem, campo.chave, e.target.value)}
          style={estiloInput}
        >
          <option value="">Selecione...</option>
          <option value="SIM">SIM</option>
          <option value="NÃO">NÃO</option>
        </select>
      )
    }

    if (campo.tipo === 'select') {
      return (
        <select
          value={valorAtual}
          onChange={(e) => handleCampoChange(item.idTriagem, campo.chave, e.target.value)}
          style={estiloInput}
        >
          {(campo.opcoes || []).map((op) => (
            <option key={op === '' ? '__vazio__' : op} value={op}>
              {op === '' ? '— (vazio)' : op}
            </option>
          ))}
        </select>
      )
    }

    return (
      <input
        type={campo.tipo === 'numero' ? 'text' : 'text'}
        inputMode={campo.tipo === 'numero' ? 'decimal' : 'text'}
        value={valorAtual}
        onChange={(e) => handleCampoChange(item.idTriagem, campo.chave, e.target.value)}
        placeholder={campo.obrigatorio ? 'Obrigatório' : 'Opcional'}
        style={estiloInput}
      />
    )
  }

  if (!fila || fila.length === 0) {
    return (
      <div
        className={className}
        style={{
          padding: '16px',
          borderRadius: '8px',
          border: '1px solid #bbf7d0',
          backgroundColor: '#f0fdf4',
          color: '#166534',
          fontSize: '13px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <span>Nenhuma pendência restante na triagem de {cfg.titulo.toLowerCase()}.</span>
        {typeof onFechar === 'function' && (
          <button
            type="button"
            onClick={onFechar}
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              border: '1px solid #16a34a',
              backgroundColor: '#ffffff',
              color: '#166534',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Fechar triagem
          </button>
        )}
      </div>
    )
  }

  return (
    <div
      className={className}
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: '10px',
        backgroundColor: '#f8fafc',
        padding: '16px',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '14px',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
            {tituloCustomizado || cfg.titulo}
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#475569' }}>
            Registros pendentes na fila: <strong>{fila.length}</strong> • Cada item é validado e gravado individualmente no banco ao confirmar.
          </p>
        </div>

        {typeof onFechar === 'function' && (
          <button
            type="button"
            onClick={onFechar}
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Fechar
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {fila.map((item) => {
          const estaSalvando = salvandoId === item.idTriagem
          const pendenciasAtuais = item.pendencias || []
          const podeSalvar = item.valido && pendenciasAtuais.length === 0 && !estaSalvando

          return (
            <div
              key={item.idTriagem}
              style={{
                backgroundColor: '#ffffff',
                border: podeSalvar ? '1px solid #86efac' : '1px solid #fecaca',
                borderRadius: '8px',
                padding: '14px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  marginBottom: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: '#e2e8f0',
                      color: '#0f172a',
                      fontSize: '11px',
                      fontWeight: 700,
                    }}
                  >
                    Linha {item.linha}
                  </span>

                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: podeSalvar ? '#dcfce7' : '#fee2e2',
                      color: podeSalvar ? '#166534' : '#991b1b',
                      fontSize: '11px',
                      fontWeight: 700,
                    }}
                  >
                    {podeSalvar
                      ? 'Pronto para salvar'
                      : `${pendenciasAtuais.length} pendência(s)`}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => handleDescartarItem(item.idTriagem)}
                    disabled={estaSalvando}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      color: '#475569',
                      fontSize: '12px',
                      cursor: estaSalvando ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Descartar linha
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSalvarItem(item.idTriagem)}
                    disabled={!podeSalvar}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: podeSalvar ? '#16a34a' : '#94a3b8',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: podeSalvar ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {estaSalvando ? 'Salvando...' : 'Salvar no banco'}
                  </button>
                </div>
              </div>

              {pendenciasAtuais.length > 0 && (
                <div
                  style={{
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    marginBottom: '12px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#991b1b', marginBottom: '4px' }}>
                    Pendências identificadas:
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', color: '#991b1b' }}>
                    {pendenciasAtuais.map((p, idx) => (
                      <li key={`${item.idTriagem}-p-${idx}`}>
                        <strong>{p.campo}:</strong> {p.mensagem}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {item.erroPersistencia && (
                <div
                  style={{
                    backgroundColor: '#fff7ed',
                    border: '1px solid #fdba74',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    marginBottom: '12px',
                    fontSize: '12px',
                    color: '#9a3412',
                  }}
                >
                  <strong>Erro ao gravar:</strong> {item.erroPersistencia}
                </div>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                  gap: '10px',
                }}
              >
                {cfg.campos.map((campo) => {
                  const errosCampo = item.pendenciasPorCampo?.[campo.chave] || []
                  return (
                    <div key={`${item.idTriagem}-${campo.chave}`}>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '11px',
                          fontWeight: 600,
                          color: errosCampo.length > 0 ? '#b91c1c' : '#334155',
                          marginBottom: '4px',
                        }}
                      >
                        {campo.rotulo}
                        {campo.obrigatorio ? ' *' : ''}
                      </label>
                      {renderControleCampo(item, campo)}
                      {errosCampo.map((msg, idx) => (
                        <div
                          key={`${item.idTriagem}-${campo.chave}-err-${idx}`}
                          style={{ fontSize: '11px', color: '#dc2626', marginTop: '3px' }}
                        >
                          {msg}
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
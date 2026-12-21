// Saldo com outra pessoa (ex.: a mãe): um crédito que vai sendo consumido. Não é gasto nem empréstimo com juros.
//
// pessoa = { id, nome, movimentos: [{ id, data, valorCentavos, descricao }] }
// - movimento = dinheiro que EU entreguei à pessoa (aumenta o crédito e sai do meu caixa na data);
//   pagar a diferença quando eu fico devendo também é um movimento.
// - uso = lançamento com forma 'pessoa' e `pessoaId`: ela pagou (ex.: parcelou no cartão dela) algo para mim.
//   Entra nos meus gastos por categoria, mas não sai do meu caixa: consome o crédito.
// saldo = entregue − usado. Positivo: crédito que sobra. Negativo: quanto eu devo a ela.
// Usos com data futura contam no saldo (já estão combinados) e aparecem como "previstos".

import { somar } from '../utils/dinheiro.js';

export function usosDaPessoa(estado, pessoaId) {
  return (estado.lancamentos || [])
    .filter((l) => l.forma === 'pessoa' && l.pessoaId === pessoaId)
    .sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Situação do saldo com uma pessoa:
 * { pessoa, entregue, usado, usadoAteHoje, saldo, sobra, devo, usos, movimentos }
 */
export function saldoComPessoa(estado, pessoa, hoje) {
  const movimentos = [...(pessoa.movimentos || [])].sort((a, b) => a.data.localeCompare(b.data));
  const usos = usosDaPessoa(estado, pessoa.id);
  const entregue = somar(movimentos.map((m) => m.valorCentavos));
  const usado = somar(usos.map((u) => u.valorCentavos));
  const usadoAteHoje = somar(usos.filter((u) => u.data <= hoje).map((u) => u.valorCentavos));
  const saldo = entregue - usado;
  return {
    pessoa, entregue, usado, usadoAteHoje, saldo,
    sobra: Math.max(0, saldo), devo: Math.max(0, -saldo),
    usos, movimentos,
  };
}

/** Movimentos de todas as pessoas como saídas do meu caixa. */
export function fluxosPessoas(estado) {
  return (estado.pessoas || []).flatMap((p) => (p.movimentos || []).map((m) => ({
    data: m.data, valorCentavos: -m.valorCentavos,
    descricao: m.descricao || `Dinheiro para ${p.nome}`, origem: 'pessoa',
  })));
}

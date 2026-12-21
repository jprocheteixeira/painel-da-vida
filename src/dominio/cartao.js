// Cartão de crédito e formas de pagamento.
//
// Uma compra no cartão é um lançamento com forma 'cartao', valor TOTAL e nº de parcelas. As parcelas não são
// gravadas: saem da regra (total ÷ parcelas, o resto dos centavos na 1ª), uma por fatura, a partir da fatura
// em que a compra cai. Premissas (editáveis em Caixa → Contas e parâmetros):
// - a compra feita até o dia de fechamento entra na fatura que fecha naquele mês; depois dele, na seguinte;
// - a fatura vence no dia de vencimento (no mesmo mês do fechamento, se o vencimento vem depois; senão no mês seguinte);
// - a 1ª fatura pode ser escolhida à mão no lançamento (`primeiraFatura`, "aaaa-mm"), e então vale ela.
// No caixa, a parcela sai no dia do vencimento (sem passar para o dia útil: o conservador é pagar antes).
//
// Compra no cartão de OUTRA pessoa (forma 'pessoa', com `pessoaId`) não sai do caixa: consome o saldo com
// essa pessoa (ver pessoas.js). As parcelas dela aparecem só como informação.

import { mesDe, somarMeses } from '../utils/datas.js';
import { diaNoMes } from './gastos.js';

export const CARTAO_PADRAO = Object.freeze({
  nome: 'Cartão de crédito',
  diaFechamento: 17,
  diaVencimento: 20,
});

export const FORMAS = Object.freeze({
  pix: 'Pix',
  cartao: 'Cartão de crédito',
  debito: 'Débito',
  dinheiro: 'Dinheiro',
  boleto: 'Boleto',
  pessoa: 'Cartão de outra pessoa',
});

export const ehParcelavel = (forma) => forma === 'cartao' || forma === 'pessoa';

/** Mês ("aaaa-mm") da fatura em que cai uma compra feita em `data`. */
export function faturaDaCompra(data, cartao = CARTAO_PADRAO) {
  const dia = Number(data.slice(8));
  const fechaEm = dia <= cartao.diaFechamento ? mesDe(data) : somarMeses(mesDe(data), 1);
  return cartao.diaVencimento > cartao.diaFechamento ? fechaEm : somarMeses(fechaEm, 1);
}

/** Data de vencimento da fatura do mês `mes`. */
export function vencimentoFatura(mes, cartao = CARTAO_PADRAO) {
  return diaNoMes(mes, cartao.diaVencimento);
}

/** Divide o total em `n` parcelas inteiras; os centavos que sobram vão na 1ª. */
export function dividirParcelas(totalCentavos, n) {
  const qtd = Math.max(1, Math.trunc(n) || 1);
  const base = Math.floor(totalCentavos / qtd);
  return Array.from({ length: qtd }, (_, i) => base + (i === 0 ? totalCentavos - base * qtd : 0));
}

/**
 * Parcelas de um lançamento: [{ n, total, mes, data, valorCentavos }].
 * Cartão: uma por fatura, na data de vencimento. Outra pessoa: os meses são só informativos.
 * Pix, débito, dinheiro e boleto: uma "parcela" única na data do lançamento.
 */
export function parcelasDoLancamento(l, cartao = CARTAO_PADRAO) {
  if (!ehParcelavel(l.forma)) {
    return [{ n: 1, total: 1, mes: mesDe(l.data), data: l.data, valorCentavos: l.valorCentavos }];
  }
  const valores = dividirParcelas(l.valorCentavos, l.parcelas);
  const mes0 = l.primeiraFatura || (l.forma === 'cartao' ? faturaDaCompra(l.data, cartao) : somarMeses(mesDe(l.data), 1));
  return valores.map((valorCentavos, i) => {
    const mes = somarMeses(mes0, i);
    return { n: i + 1, total: valores.length, mes, data: vencimentoFatura(mes, cartao), valorCentavos };
  });
}

/**
 * Situação de um lançamento: 'pendente' (a confirmar, marcado pelo usuário), 'pago' (marcado, ou todo o dinheiro
 * já saiu até hoje) ou 'previsto'. Compra no cartão só fica paga depois do vencimento da última parcela.
 */
export function statusDoLancamento(l, hoje, cartao = CARTAO_PADRAO) {
  if (l.status === 'pendente') return 'pendente';
  if (l.status === 'pago') return 'pago';
  const ultima = parcelasDoLancamento(l, cartao).at(-1);
  const sai = l.forma === 'pessoa' ? l.data : ultima.data;
  return sai <= hoje ? 'pago' : 'previsto';
}

export const ROTULO_STATUS = Object.freeze({ pago: 'Pago', previsto: 'Previsto', pendente: 'A confirmar' });

/** Todas as parcelas de compras no cartão, com o lançamento de origem. */
export function parcelasNoCartao(estado) {
  const cartao = estado.cartao || CARTAO_PADRAO;
  return estado.lancamentos
    .filter((l) => l.forma === 'cartao')
    .flatMap((l) => parcelasDoLancamento(l, cartao).map((p) => ({ ...p, lancamento: l })));
}

/**
 * Faturas do cartão entre dois meses (inclusive): [{ mes, vencimento, totalCentavos, itens }].
 * itens: [{ descricao, categoriaId, n, total, valorCentavos, lancamentoId }]
 */
export function faturas(estado, deMes, ateMes) {
  const cartao = estado.cartao || CARTAO_PADRAO;
  const parcelas = parcelasNoCartao(estado);
  const lista = [];
  for (let mes = deMes; mes <= ateMes; mes = somarMeses(mes, 1)) {
    const itens = parcelas.filter((p) => p.mes === mes).map((p) => ({
      descricao: p.lancamento.nota || 'Compra no cartão', categoriaId: p.lancamento.categoriaId,
      n: p.n, total: p.total, valorCentavos: p.valorCentavos, lancamentoId: p.lancamento.id, dataCompra: p.lancamento.data,
    }));
    lista.push({
      mes, vencimento: vencimentoFatura(mes, cartao), itens,
      totalCentavos: itens.reduce((s, i) => s + i.valorCentavos, 0),
    });
  }
  return lista;
}

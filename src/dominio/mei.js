// MEI: DAS mensal (o restante — status, limite e DASN — vem na F4).
// Premissa: o DAS da competência M vence no dia `diaVencimento` do mês M+1; o valor é fixo e editável
// (R$ 86,05 informado pelo usuário para 2026). Para não depender da regra de prorrogação, o LEMBRETE
// usa o último dia útil até o vencimento (se o dia 20 cair num domingo, lembra na sexta).
// Pagamentos ficam em `dasPagos` ({ competencia: data do pagamento }).
// DAS pago com dinheiro de outra pessoa fica em `dasTerceiros` ({ competencia: { quem, pedidoEm } }):
// continua lembrado, mas não sai dos gastos nem do saldo do usuário.

import { mesDe, somarMeses, somarDias } from '../utils/datas.js';
import { ehDiaUtil } from './calendario.js';

export const MEI_PADRAO = Object.freeze({
  valorDasCentavos: 8605,
  diaVencimentoDas: 20,
  // Premissa informada pelo usuário (conferir no PGMEI): vencimento em dia sem expediente passa para o
  // próximo dia útil. Só muda quando o DAS conta como ATRASADO; o lembrete segue no último dia útil antes.
  prorrogaDiaUtil: true,
});

/** Vencimento do DAS da competência `mes`. */
export function vencimentoDas(mes, mei = MEI_PADRAO) {
  return `${somarMeses(mes, 1)}-${String(mei.diaVencimentoDas).padStart(2, '0')}`;
}

/**
 * DAS das competências desde a abertura até `ateMes` (inclusive).
 * `valores` ({ competencia: centavos }) troca o valor de um mês (ex.: DAS pago com multa e juros).
 */
export function dasDoPeriodo(aberturaMei, ateMes, mei = MEI_PADRAO, valores = {}) {
  if (!aberturaMei) return [];
  const lista = [];
  for (let m = mesDe(aberturaMei); m <= ateMes; m = somarMeses(m, 1)) {
    const valorCentavos = Number.isInteger(valores?.[m]) ? valores[m] : mei.valorDasCentavos;
    lista.push({ competencia: m, vencimento: vencimentoDas(m, mei), valorCentavos });
  }
  return lista;
}

/** Prazo final: o vencimento, ou o próximo dia útil se a prorrogação estiver ligada. */
export function prazoFinalDas(vencimento, feriados, mei = MEI_PADRAO) {
  if (mei.prorrogaDiaUtil === false) return vencimento;
  let d = vencimento;
  while (!ehDiaUtil(d, feriados)) d = somarDias(d, 1);
  return d;
}

/** Último dia útil até o vencimento (data segura para pagar). */
export function dataLembreteDas(vencimento, feriados) {
  let d = vencimento;
  while (!ehDiaUtil(d, feriados)) d = somarDias(d, -1);
  return d;
}

/**
 * DAS com situação, da abertura até `ateMes`:
 * [{ competencia, vencimento, pagarAte, prazoFinal, valorCentavos, valorAlterado, pagoEm, pagoPor, pedidoEm }]
 */
export function situacaoDas(estado, ateMes) {
  const pagos = estado.dasPagos || {};
  const terceiros = estado.dasTerceiros || {};
  return dasDoPeriodo(estado.perfil.aberturaMei, ateMes, estado.mei, estado.dasValores).map((d) => ({
    ...d,
    valorAlterado: Number.isInteger(estado.dasValores?.[d.competencia]),
    pagarAte: dataLembreteDas(d.vencimento, estado.feriados),
    prazoFinal: prazoFinalDas(d.vencimento, estado.feriados, estado.mei),
    pagoEm: pagos[d.competencia] || null,
    pagoPor: terceiros[d.competencia]?.quem || null,
    pedidoEm: terceiros[d.competencia]?.pedidoEm || null,
  }));
}

/** true se o DAS da competência é pago com dinheiro de outra pessoa. */
export function dasDeTerceiro(estado, competencia) {
  return Boolean(estado.dasTerceiros?.[competencia]?.quem);
}

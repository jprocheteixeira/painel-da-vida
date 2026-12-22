// Visões resumidas para a tela inicial e o calendário do mês (puro, sem DOM).

import { fluxos, fluxoDiario, fimDoDiario, resumoTopo } from './caixa.js';
import { resumoDoMes } from './gastos.js';
import { mesDe, ultimoDiaDoMes, intervaloDias, somarDias } from '../utils/datas.js';
import { somar } from '../utils/dinheiro.js';

const maior = (a, b) => (a > b ? a : b);

/** Movimentos do fluxo diário depois de `hoje`, um por linha, com o saldo no fim daquele dia. */
export function proximosMovimentos(diario, hoje, limite = 5) {
  const lista = [];
  for (const d of diario.dias) {
    if (d.data <= hoje) continue;
    for (const m of d.movimentos) lista.push({ ...m, saldoDoDia: d.saldo });
    if (lista.length >= limite) break;
  }
  return lista.slice(0, limite);
}

/**
 * Tudo o que a tela inicial mostra:
 * saldo hoje, menor saldo até o próximo recebimento, próximos movimentos, a série do gráfico (de hoje em diante),
 * gasto do mês e o que o resumoTopo já calcula (próximo vencimento, pessoas…).
 */
export function resumoInicio(estado, hoje, { dias = 60, limite = 5 } = {}) {
  const topo = resumoTopo(estado, hoje);
  const ate = maior(fimDoDiario(estado, hoje), somarDias(hoje, dias));
  const limiteHorizonte = ultimoDiaDoMes(estado.caixa.horizonte);
  const diario = fluxoDiario(estado, hoje, ate < limiteHorizonte ? ate : limiteHorizonte);
  const daquiPraFrente = diario.dias.filter((d) => d.data >= hoje);
  const serie = daquiPraFrente.length ? daquiPraFrente : diario.dias.slice(-1);
  const rec = topo.proximoRecebimento;
  const antes = rec ? serie.filter((d) => d.data < rec.data) : serie;
  const base = antes.length ? antes : serie;
  const menorDia = base.reduce((a, d) => (d.saldo < a.saldo ? d : a), base[0]);
  return {
    ...topo,
    informado: Boolean(estado.caixa.saldoEm),
    menorAteReceber: { data: menorDia.data, saldo: menorDia.saldo },
    proximos: proximosMovimentos(diario, hoje, limite),
    serie: serie.map((d) => ({ data: d.data, saldo: d.saldo, entradas: d.entradas, saidas: d.saidas })),
    gastoDoMes: resumoDoMes(estado, mesDe(hoje)).total,
    reserva: estado.caixa.reservaMinimaCentavos,
  };
}

/**
 * Calendário de um mês (aaaa-mm): um item por dia com os movimentos de dinheiro (entradas positivas,
 * saídas negativas) e o saldo no fim do dia, quando o dia está depois do saldo informado.
 * { mes, dias: [{ data, movimentos, entradas, saidas, saldo|null, hoje, futuro }], saldoInicio, saldoFim,
 *   entradas, saidas }
 */
export function calendarioDoMes(estado, hoje, mes) {
  const inicioMes = `${mes}-01`;
  const fimMes = ultimoDiaDoMes(mes);
  const base = estado.caixa.saldoEm || hoje;
  const diario = fimMes > base ? fluxoDiario(estado, hoje, fimMes) : null;
  const porDiaDiario = Object.fromEntries((diario?.dias || []).map((d) => [d.data, d]));
  // dias até o saldo informado (inclusive): movimentos do fluxo, sem saldo (já estão dentro do saldo informado)
  const antigos = {};
  for (const f of fluxos(estado, hoje)) {
    if (f.data >= inicioMes && f.data <= fimMes && f.data <= base) (antigos[f.data] ||= []).push(f);
  }
  const dias = intervaloDias(inicioMes, fimMes).map((data) => {
    const d = porDiaDiario[data];
    const movimentos = d && data > base ? d.movimentos : antigos[data] || [];
    return {
      data,
      movimentos,
      entradas: somar(movimentos.filter((m) => m.valorCentavos > 0).map((m) => m.valorCentavos)),
      saidas: somar(movimentos.filter((m) => m.valorCentavos < 0).map((m) => m.valorCentavos)),
      saldo: d ? d.saldo : null,
      hoje: data === hoje,
      futuro: data > hoje,
    };
  });
  const comSaldo = dias.filter((d) => d.saldo != null);
  const vespera = porDiaDiario[somarDias(inicioMes, -1)];
  return {
    mes,
    dias,
    saldoInicio: vespera ? vespera.saldo : null, // null: o mês começa antes do saldo informado
    saldoFim: comSaldo.length ? comSaldo.at(-1).saldo : null,
    entradas: somar(dias.map((d) => d.entradas)),
    saidas: -somar(dias.map((d) => d.saidas)),
  };
}

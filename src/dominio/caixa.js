// Fluxo de caixa: competência × caixa, projeção de saldo e simulador "e se".
//
// Fluxo = { data, valorCentavos (com sinal), descricao, origem }.
// Premissas:
// - o saldo informado nas contas vale no fim do dia `caixa.saldoEm`; só entram fluxos depois dessa data;
// - um recebimento por item da OC, no valor fixo do item, na data de pagamento real; se ainda não pago,
//   na data prevista (emissão prevista na janela 15–20 + prazo, passando para o próximo dia útil);
// - DAS, gastos fixos e parcelas são considerados pagos no vencimento;
// - gastos lançados entram na data do lançamento; compra no cartão sai em parcelas no vencimento de cada fatura
//   (somadas num fluxo "Fatura do cartão" por vencimento); compra no cartão de outra pessoa não sai do caixa;
// - dinheiro entregue a outra pessoa (saldo com a mãe) sai na data da entrega;
// - a estimativa mensal de gastos (soma de `estimativas`) é um PISO do mês: no último dia de cada mês
//   entra só a diferença entre a estimativa e o que já se conhece do mês (lançados + fixos + parcelas),
//   para não contar duas vezes. Pode ser desligada (`caixa.usarEstimativa = false`).

import { mesDe, intervaloMeses, ultimoDiaDoMes } from '../utils/datas.js';
import { somar } from '../utils/dinheiro.js';
import { linhaDoTempo } from './prazos.js';
import { dasDoPeriodo, dasDeTerceiro, situacaoDas } from './mei.js';
import { ocorrenciasFixo, ocorrenciasParcelamento, gastoConhecidoNoMes, totalEstimativa } from './gastos.js';
import { parcelasNoCartao, faturas, CARTAO_PADRAO } from './cartao.js';
import { fluxosPessoas, saldoComPessoa } from './pessoas.js';
import { somarDias, intervaloDias, diferencaDias } from '../utils/datas.js';

export const CAIXA_PADRAO = Object.freeze({
  saldoEm: null,
  reservaMinimaCentavos: 100000,
  horizonte: '2027-06', // o último item da OC é pago por volta de maio
  usarEstimativa: true,
  incluirPendentes: true, // gastos "a confirmar" entram no saldo (false = só o que é certo)
  diarioAte: null, // fim do fluxo dia a dia (null = 2 meses depois do saldo informado)
});

/**
 * Recebimentos da OC, um por item: { data, maisCedo, maisTarde, valorCentavos, competencia (mês do item), … }.
 * maisCedo/maisTarde: intervalo do pagamento conforme a NF saia no início ou no fim da janela.
 */
export function recebimentos(estado, hoje) {
  const { contrato, feriados, marcas, medicoes } = estado;
  return linhaDoTempo({ contrato, feriados, marcas, medicoes }, hoje)
    .filter((l) => l.valorCentavos > 0)
    .map((l) => ({
      data: l.datas.pagamento.data,
      maisCedo: l.datas.pagamento.real ? l.datas.pagamento.data : l.datas.pagamento.maisCedo,
      maisTarde: l.datas.pagamento.real ? l.datas.pagamento.data : l.datas.pagamento.maisTarde,
      valorCentavos: l.valorCentavos,
      competencia: l.mes,
      item: l.item.n,
      real: l.datas.pagamento.real,
      informado: l.datas.pagamento.informado,
      previsto: l.medicao.estado === 'trabalhando',
      perdida: l.datas.perdida,
      descricao: `Recebimento PJ · item ${l.item.n} da OC`,
      origem: 'pj',
    }))
    .sort((a, b) => a.data.localeCompare(b.data));
}

/** Ocorrências de um gasto fixo mensal entre dois meses, como saídas de caixa. */
export function ocorrenciasRecorrencia(rec, deMes, ateMes) {
  return ocorrenciasFixo(rec, deMes, ateMes)
    .map((o) => ({ data: o.data, valorCentavos: -o.valorCentavos, descricao: rec.descricao, origem: 'fixo' }));
}

/** Restante da estimativa mensal: um fluxo no último dia de cada mês, do mês atual em diante. */
function gastoVariavelPrevisto(estado, hoje, deMes, ateMes) {
  const estimativa = estado.caixa.usarEstimativa === false ? 0 : totalEstimativa(estado.estimativas);
  if (!estimativa) return [];
  const mesAtual = mesDe(hoje);
  return intervaloMeses(deMes > mesAtual ? deMes : mesAtual, ateMes).map((m) => {
    const valor = Math.max(0, estimativa - gastoConhecidoNoMes(estado, m));
    return { data: ultimoDiaDoMes(m), valorCentavos: -valor, descricao: 'Restante da estimativa de gastos', origem: 'previsto' };
  }).filter((f) => f.valorCentavos !== 0);
}

/** Todos os fluxos previstos/realizados até o fim do horizonte. */
export function fluxos(estado, hoje) {
  const { caixa } = estado;
  const deMes = caixa.saldoEm ? mesDe(caixa.saldoEm) : mesDe(hoje);
  const ateMes = caixa.horizonte;
  const pagos = estado.dasPagos || {};
  const das = dasDoPeriodo(estado.perfil.aberturaMei, ateMes, estado.mei, estado.dasValores)
    .filter((d) => !dasDeTerceiro(estado, d.competencia)).map((d) => ({
    data: pagos[d.competencia] || d.vencimento, valorCentavos: -d.valorCentavos, descricao: `DAS do MEI (comp. ${d.competencia.slice(5)}/${d.competencia.slice(0, 4)})`, origem: 'das',
  }));
  const fixos = estado.recorrencias.flatMap((r) => ocorrenciasRecorrencia(r, deMes, ateMes));
  const parcelas = estado.parcelamentos.flatMap((p) => ocorrenciasParcelamento(p)
    .map((o) => ({ data: o.data, valorCentavos: -o.valorCentavos, descricao: `${p.descricao} (${o.n}/${o.total})`, origem: 'parcela' })));
  const lancados = lancamentosNoSaldo(estado)
    .filter((l) => l.forma !== 'cartao' && l.forma !== 'pessoa')
    .map((l) => ({ data: l.data, valorCentavos: -l.valorCentavos, descricao: l.nota || 'Gasto', origem: 'gasto', pendente: l.status === 'pendente', categoriaId: l.categoriaId, lancamentoId: l.id }));
  const variavel = gastoVariavelPrevisto(estado, hoje, deMes, ateMes);
  return [...recebimentos(estado, hoje), ...das, ...fixos, ...parcelas, ...lancados, ...fluxosCartao(estado),
    ...fluxosPessoas(estado), ...variavel]
    .filter((f) => mesDe(f.data) <= ateMes)
    .sort((a, b) => a.data.localeCompare(b.data));
}

/** Lançamentos que entram no saldo: todos, menos os "a confirmar" quando `caixa.incluirPendentes` é false. */
export function lancamentosNoSaldo(estado) {
  if (estado.caixa.incluirPendentes !== false) return estado.lancamentos;
  return estado.lancamentos.filter((l) => l.status !== 'pendente');
}

/** Parcelas do cartão somadas num fluxo por vencimento ("Fatura do cartão"). */
function fluxosCartao(estado) {
  const porData = {};
  for (const p of parcelasNoCartao({ ...estado, lancamentos: lancamentosNoSaldo(estado) })) (porData[p.data] ||= []).push(p);
  const nome = estado.cartao?.nome || CARTAO_PADRAO.nome;
  return Object.entries(porData).map(([data, ps]) => ({
    data, valorCentavos: -somar(ps.map((p) => p.valorCentavos)), origem: 'cartao',
    descricao: `Fatura · ${nome}`, pendente: ps.some((p) => p.lancamento.status === 'pendente'),
    detalhe: ps.map((p) => `${p.lancamento.nota || 'Compra'} ${p.total > 1 ? `(${p.n}/${p.total})` : ''}`.trim()).join(', '),
  }));
}

export function saldoInformado(estado) {
  return somar(estado.contas.map((c) => c.saldoCentavos || 0));
}

/**
 * Projeção mês a mês: [{ mes, entradas, saidas, saldoFinal, abaixoDaReserva }].
 * Começa no mês do saldo informado (ou no mês atual) e vai até o horizonte.
 */
export function projecao(estado, hoje) {
  const base = estado.caixa.saldoEm || hoje;
  const meses = intervaloMeses(mesDe(base), estado.caixa.horizonte);
  const lista = fluxos(estado, hoje).filter((f) => f.data > base);
  let saldo = saldoInformado(estado);
  return meses.map((mes) => {
    const doMes = lista.filter((f) => mesDe(f.data) === mes);
    const entradas = somar(doMes.filter((f) => f.valorCentavos > 0).map((f) => f.valorCentavos));
    const saidas = somar(doMes.filter((f) => f.valorCentavos < 0).map((f) => f.valorCentavos));
    saldo += entradas + saidas;
    return {
      mes, entradas, saidas, saldoFinal: saldo, fluxos: doMes,
      abaixoDaReserva: saldo < estado.caixa.reservaMinimaCentavos,
    };
  });
}

/** Saldo projetado no fim de um mês (ou null se fora da projeção). */
export function saldoNoFimDe(proj, mes) {
  return proj.find((p) => p.mes === mes)?.saldoFinal ?? null;
}

/** Saldo de hoje: o informado mais os fluxos entre a data do saldo e hoje. */
export function saldoAtual(estado, hoje) {
  const base = estado.caixa.saldoEm;
  const extra = base
    ? somar(fluxos(estado, hoje).filter((f) => f.data > base && f.data <= hoje).map((f) => f.valorCentavos))
    : 0;
  return saldoInformado(estado) + extra;
}

/** Competência × caixa por mês: o valor do item do mês (fixo) e o que efetivamente entra na conta. */
export function competenciaVsCaixa(estado, hoje) {
  const recs = recebimentos(estado, hoje);
  if (!recs.length) return [];
  const primeiro = recs.map((r) => r.competencia).sort()[0];
  const ultimo = [...recs.map((r) => mesDe(r.data)), estado.caixa.horizonte].sort().at(-1);
  return intervaloMeses(primeiro, ultimo).map((mes) => ({
    mes,
    competencia: somar(recs.filter((r) => r.competencia === mes).map((r) => r.valorCentavos)),
    caixa: somar(recs.filter((r) => mesDe(r.data) === mes).map((r) => r.valorCentavos)),
    competenciaPrevista: recs.some((r) => r.competencia === mes && r.previsto),
    caixaPrevisto: recs.some((r) => mesDe(r.data) === mes && !r.real),
  }));
}

/**
 * Simulador "e se": muda o prazo de pagamento, o dia de emissão dentro da janela (15–20) e/ou a base
 * de contagem (só para as notas ainda não emitidas) e devolve o saldo no fim do `mesAlvo`.
 * Dias por semana não mudam a receita: o valor de cada item da OC é fixo.
 */
export function simular(estado, hoje, { prazoPagamentoDias, diaEmissao, basePrazo }, mesAlvo) {
  const contrato = { ...estado.contrato };
  if (prazoPagamentoDias != null) contrato.prazoPagamentoDias = prazoPagamentoDias;
  if (diaEmissao != null) contrato.diaEmissaoPrevisto = diaEmissao;
  if (basePrazo) contrato.basePrazo = basePrazo;
  const proj = projecao({ ...estado, contrato }, hoje);
  return saldoNoFimDe(proj, mesAlvo);
}

/** Grade do simulador: prazos × dia de emissão, numa base de contagem, com a diferença para o cenário atual. */
export function gradeSimulador(estado, hoje, mesAlvo, {
  prazos = [15, 30, 45, 60], dias = [estado.contrato.nfDiaAbre, estado.contrato.nfDiaLimite], basePrazo = estado.contrato.basePrazo,
} = {}) {
  const atual = saldoNoFimDe(projecao(estado, hoje), mesAlvo);
  return {
    atual,
    basePrazo,
    linhas: prazos.map((prazo) => ({
      prazo,
      celulas: dias.map((d) => {
        const saldo = simular(estado, hoje, { prazoPagamentoDias: prazo, diaEmissao: d, basePrazo }, mesAlvo);
        return { dia: d, saldo, diferenca: saldo == null || atual == null ? null : saldo - atual };
      }),
    })),
  };
}

// ---------- fluxo dia a dia ----------

/** Último dia do fluxo diário: o escolhido, ou 2 meses depois do saldo informado (limitado ao horizonte). */
export function fimDoDiario(estado, hoje) {
  if (estado.caixa.diarioAte) return estado.caixa.diarioAte;
  const base = estado.caixa.saldoEm || hoje;
  const fim = somarDias(base, 63);
  const limite = ultimoDiaDoMes(estado.caixa.horizonte);
  return fim < limite ? fim : limite;
}

/**
 * Saldo corrente dia a dia, do dia do saldo informado (ou hoje) até `ate`:
 * { dias: [{ data, movimentos, entradas, saidas, saldo, previsto }], menor, final, inicio }
 * O dia do saldo informado não tem movimentos (o que aconteceu nele já está no saldo).
 * `menor` = { data, saldo } do ponto mais baixo (o primeiro, se empatar).
 */
export function fluxoDiario(estado, hoje, ate = fimDoDiario(estado, hoje)) {
  const inicio = estado.caixa.saldoEm || hoje;
  const lista = fluxos(estado, hoje).filter((f) => f.data > inicio && f.data <= ate);
  const porDia = {};
  for (const f of lista) (porDia[f.data] ||= []).push(f);
  let saldo = saldoInformado(estado);
  const dias = (ate >= inicio ? intervaloDias(inicio, ate) : [inicio]).map((data) => {
    const movimentos = porDia[data] || [];
    const entradas = somar(movimentos.filter((m) => m.valorCentavos > 0).map((m) => m.valorCentavos));
    const saidas = somar(movimentos.filter((m) => m.valorCentavos < 0).map((m) => m.valorCentavos));
    saldo += entradas + saidas;
    return { data, movimentos, entradas, saidas, saldo, previsto: data > hoje };
  });
  const menor = dias.reduce((a, d) => (d.saldo < a.saldo ? d : a), dias[0]);
  return { inicio, ate, dias, menor: { data: menor.data, saldo: menor.saldo }, final: dias.at(-1).saldo };
}

/**
 * "Saldo mínimo antes de receber": para cada recebimento dentro do fluxo diário, o menor saldo entre o
 * recebimento anterior (ou o início) e a véspera dele — a folga que você tem até o dinheiro entrar.
 * [{ recebimento, menor: { data, saldo }, diasAte, saldoDepois }]
 */
export function minimosAntesDeReceber(estado, hoje, diario = fluxoDiario(estado, hoje)) {
  const recs = recebimentos(estado, hoje).filter((r) => r.data > diario.inicio && r.data <= diario.ate);
  let de = diario.inicio;
  return recs.map((r) => {
    const janela = diario.dias.filter((d) => d.data >= de && d.data < r.data);
    const menor = janela.reduce((a, d) => (d.saldo < a.saldo ? d : a), janela[0] || diario.dias[0]);
    const dia = diario.dias.find((d) => d.data === r.data);
    de = r.data;
    return {
      recebimento: r,
      menor: { data: menor.data, saldo: menor.saldo },
      diasAte: diferencaDias(hoje, r.data),
      saldoDepois: dia ? dia.saldo : null,
    };
  });
}

/**
 * Faturas do cartão com o alerta "fatura maior que o que entra no mês":
 * [{ ...fatura, entradasCentavos, acimaDasEntradas, saldoNoVencimento }]
 */
export function faturasComAlerta(estado, hoje, deMes, ateMes) {
  const recs = recebimentos(estado, hoje);
  const diario = fluxoDiario(estado, hoje, ultimoDiaDoMes(ateMes));
  return faturas(estado, deMes, ateMes).map((f) => {
    const entradasCentavos = somar(recs.filter((r) => mesDe(r.data) === f.mes).map((r) => r.valorCentavos));
    const dia = diario.dias.find((d) => d.data === f.vencimento);
    return {
      ...f, entradasCentavos,
      acimaDasEntradas: f.totalCentavos > 0 && f.totalCentavos > entradasCentavos,
      saldoNoVencimento: dia ? dia.saldo : null,
    };
  });
}

/**
 * Resumo do topo: saldo hoje, próximo recebimento, próxima fatura e saldo com cada pessoa.
 */
export function resumoTopo(estado, hoje) {
  const proxRec = recebimentos(estado, hoje).find((r) => r.data > hoje && !r.real) || null;
  const mesHoje = mesDe(hoje);
  const ateMes = estado.caixa.horizonte > mesHoje ? estado.caixa.horizonte : mesHoje;
  const proxFatura = faturasComAlerta(estado, hoje, mesHoje, ateMes)
    .find((f) => f.vencimento >= hoje && f.totalCentavos > 0) || null;
  const diario = fluxoDiario(estado, hoje);
  // próximo vencimento: a fatura ou o DAS que vence primeiro (DAS ainda não pago, que é seu)
  const das = situacaoDas(estado, ateMes)
    .filter((d) => !d.pagoEm && !d.pagoPor && d.prazoFinal >= hoje)
    .map((d) => ({ tipo: 'das', data: d.pagarAte >= hoje ? d.pagarAte : d.prazoFinal, valorCentavos: d.valorCentavos, competencia: d.competencia }))[0];
  const fat = proxFatura ? { tipo: 'fatura', data: proxFatura.vencimento, valorCentavos: proxFatura.totalCentavos, fatura: proxFatura } : null;
  const vencimentos = [das, fat].filter(Boolean).sort((a, b) => a.data.localeCompare(b.data));
  return {
    saldoHoje: saldoAtual(estado, hoje),
    proximoVencimento: vencimentos[0] || null,
    vencimentosNoMesmoDia: vencimentos.filter((v) => v.data === vencimentos[0]?.data),
    proximoRecebimento: proxRec,
    proximaFatura: proxFatura,
    pessoas: (estado.pessoas || []).map((p) => saldoComPessoa(estado, p, hoje)),
    menor: diario.menor,
    final: { data: diario.ate, saldo: diario.final },
  };
}

/** Entradas e saídas por mês dentro do fluxo diário: [{ mes, entradas, saidas (positivo), saldoFinal, previsto }]. */
export function entradasSaidasPorMes(estado, hoje, diario = fluxoDiario(estado, hoje)) {
  const meses = intervaloMeses(mesDe(diario.inicio), mesDe(diario.ate));
  return meses.map((mes) => {
    const dias = diario.dias.filter((d) => mesDe(d.data) === mes);
    return {
      mes,
      entradas: somar(dias.map((d) => d.entradas)),
      saidas: -somar(dias.map((d) => d.saidas)),
      saldoFinal: dias.at(-1)?.saldo ?? 0,
      previsto: dias.some((d) => d.previsto && (d.entradas || d.saidas)),
    };
  });
}

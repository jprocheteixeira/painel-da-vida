import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoInicial, migrar, VERSAO_ATUAL } from '../src/storage/migracoes.js';
import {
  faturaDaCompra, vencimentoFatura, dividirParcelas, parcelasDoLancamento, faturas, statusDoLancamento,
} from '../src/dominio/cartao.js';
import { saldoComPessoa } from '../src/dominio/pessoas.js';
import {
  fluxoDiario, minimosAntesDeReceber, faturasComAlerta, resumoTopo, saldoAtual, recebimentos, entradasSaidasPorMes,
} from '../src/dominio/caixa.js';
import { gastosDoMes, totaisPorCategoria } from '../src/dominio/gastos.js';
import { situacaoDas, prazoFinalDas } from '../src/dominio/mei.js';
import { mesclarPacote, lerArquivo } from '../src/storage/backup.js';
import { gerarItens } from '../src/dominio/oc.js';

// Valores fictícios; datas e feriados reais (2026/2027).
const CARTAO = { nome: 'Cartão', diaFechamento: 17, diaVencimento: 20 };

test('fatura da compra: até o fechamento entra na deste mês; depois, na seguinte', () => {
  assert.equal(faturaDaCompra('2026-12-17', CARTAO), '2026-12');
  assert.equal(faturaDaCompra('2026-12-18', CARTAO), '2027-01');
  assert.equal(faturaDaCompra('2026-12-31', CARTAO), '2027-01');
  // vencimento antes do fechamento (fecha 28, vence 5): fatura do mês seguinte
  assert.equal(faturaDaCompra('2026-12-10', { diaFechamento: 28, diaVencimento: 5 }), '2027-01');
  assert.equal(vencimentoFatura('2027-02', CARTAO), '2027-02-20');
  assert.equal(vencimentoFatura('2027-02', { diaVencimento: 31 }), '2027-02-28');
});

test('parcelas: total dividido, centavos que sobram na 1ª', () => {
  assert.deepEqual(dividirParcelas(100000, 3), [33334, 33333, 33333]);
  assert.deepEqual(dividirParcelas(5000, 1), [5000]);
  const l = { data: '2026-12-18', valorCentavos: 90000, forma: 'cartao', parcelas: 3 };
  assert.deepEqual(parcelasDoLancamento(l, CARTAO).map((p) => [p.n, p.data, p.valorCentavos]), [
    [1, '2027-01-20', 30000], [2, '2027-02-20', 30000], [3, '2027-03-20', 30000],
  ]);
  // 1ª fatura escolhida à mão
  assert.equal(parcelasDoLancamento({ ...l, primeiraFatura: '2027-02' }, CARTAO)[0].data, '2027-02-20');
  // Pix: uma só, na data
  assert.deepEqual(parcelasDoLancamento({ data: '2026-12-30', valorCentavos: 4000, forma: 'pix', parcelas: 1 }, CARTAO)
    .map((p) => p.data), ['2026-12-30']);
});

/** Cenário fictício: saldo 1.000 em 19/12, recebimentos de 2.000 por item. */
function cenario() {
  const e = estadoInicial();
  e.perfil.aberturaMei = '2026-10-03';
  Object.assign(e.contrato, {
    inicio: '2026-10-13', fim: '2027-04-15', dataEntradaOC: '2026-10-15',
    itensOC: gerarItens({ quantidade: 4, valorCentavos: 200000, primeiroDespacho: '2026-11-15' }),
  });
  // item 1: recebido em 16/12 (antes do saldo informado, já está nele)
  e.medicoes['2026-11'] = { mes: '2026-11', estado: 'pago', historico: { nf_emitida: '2026-11-17', pago: '2026-12-16' }, resumo: '', numeroNF: '1', itemOC: 1 };
  e.contas = [{ id: 'pj', nome: 'Conta', saldoCentavos: 100000 }];
  e.caixa.saldoEm = '2026-12-19';
  e.caixa.diarioAte = '2027-02-20';
  e.cartao = { ...CARTAO };
  e.dasPagos = { '2026-10': '2026-12-19' };
  e.dasValores = { '2026-10': 9000 };
  e.pessoas = [{ id: 'pe1', nome: 'Mãe', movimentos: [{ id: 'm1', data: '2026-12-20', valorCentavos: 50000, descricao: 'Ajuda' }] }];
  e.lancamentos = [
    { id: 'g1', data: '2026-12-18', valorCentavos: 60000, categoriaId: 'carro', nota: 'Peças', forma: 'cartao', parcelas: 2 },
    { id: 'g2', data: '2026-12-30', valorCentavos: 20000, categoriaId: 'viagem', nota: 'Viagem', forma: 'pix', parcelas: 1 },
    { id: 'g3', data: '2026-12-28', valorCentavos: 70000, categoriaId: 'carro', nota: 'Pneus', forma: 'pessoa', pessoaId: 'pe1', parcelas: 2 },
  ];
  return e;
}

test('saldo com a pessoa: crédito, usado, quanto sobra ou quanto devo', () => {
  const e = cenario();
  const s = saldoComPessoa(e, e.pessoas[0], '2026-12-20');
  assert.deepEqual([s.entregue, s.usado, s.usadoAteHoje, s.sobra, s.devo], [50000, 70000, 0, 0, 20000]);
  // pagando a diferença, zera
  e.pessoas[0].movimentos.push({ id: 'm2', data: '2027-01-25', valorCentavos: 20000 });
  const s2 = saldoComPessoa(e, e.pessoas[0], '2026-12-20');
  assert.deepEqual([s2.saldo, s2.devo], [0, 0]);
});

test('compra no cartão de outra pessoa entra nos gastos, mas não no caixa', () => {
  const e = cenario();
  const dez = gastosDoMes(e, '2026-12');
  assert.ok(dez.some((g) => g.id === 'g3' && g.valorCentavos === 70000));
  assert.ok(dez.some((g) => g.id === 'g1' && g.valorCentavos === 60000)); // cartão: inteira no mês da compra
  const d = fluxoDiario(e, '2026-12-20');
  assert.ok(!d.dias.some((x) => x.movimentos.some((m) => /Pneus/.test(m.descricao))));
});

test('fluxo dia a dia: saldo corrente, ponto mais baixo e saldo final', () => {
  const e = cenario();
  const d = fluxoDiario(e, '2026-12-20');
  assert.equal(d.inicio, '2026-12-19');
  assert.equal(d.dias[0].saldo, 100000); // dia do saldo informado: sem movimentos
  const dia = (iso) => d.dias.find((x) => x.data === iso);
  // 21/12: DAS de nov (vence domingo 20/12) + ajuda à mãe (20/12)
  assert.equal(dia('2026-12-20').saldo, 100000 - 8605 - 50000);
  assert.equal(dia('2026-12-30').saldo, 100000 - 8605 - 50000 - 20000);
  assert.deepEqual(d.menor, { data: '2026-12-30', saldo: 21395 });
  // item 2 previsto em 19/01 (NF no dia 20/12 + 30), fatura e DAS em 20/01
  assert.equal(dia('2027-01-19').entradas, 200000);
  assert.equal(dia('2027-01-20').saidas, -30000 - 8605);
  assert.equal(d.final, 21395 + 200000 - 30000 - 8605 + 200000 - 30000 - 8605);
  assert.equal(saldoAtual(e, '2026-12-20'), 100000 - 8605 - 50000);
});

test('mínimo antes de cada recebimento e alerta da fatura', () => {
  const e = cenario();
  const m = minimosAntesDeReceber(e, '2026-12-20');
  assert.deepEqual(m.map((x) => [x.recebimento.item, x.menor.data, x.menor.saldo]), [
    [2, '2026-12-30', 21395],
    [3, '2027-01-20', 21395 + 200000 - 38605],
  ]);
  const f = faturasComAlerta(e, '2026-12-20', '2027-01', '2027-02');
  assert.deepEqual(f.map((x) => [x.mes, x.totalCentavos, x.entradasCentavos, x.acimaDasEntradas]), [
    ['2027-01', 30000, 200000, false], ['2027-02', 30000, 200000, false],
  ]);
  // fatura maior que a entrada do mês: alerta
  e.lancamentos.push({ id: 'g4', data: '2026-12-19', valorCentavos: 500000, categoriaId: 'outros', nota: 'TV', forma: 'cartao', parcelas: 1 });
  assert.equal(faturasComAlerta(e, '2026-12-20', '2027-01', '2027-01')[0].acimaDasEntradas, true);
  assert.equal(faturas(e, '2027-01', '2027-01')[0].itens.length, 2);
});

test('resumo do topo e DAS com valor do mês e prazo prorrogado', () => {
  const e = cenario();
  const r = resumoTopo(e, '2026-12-20');
  assert.equal(r.proximoRecebimento.item, 2);
  assert.deepEqual([r.proximaFatura.vencimento, r.proximaFatura.totalCentavos], ['2027-01-20', 30000]);
  assert.equal(r.pessoas[0].devo, 20000);
  const das = situacaoDas(e, '2026-12');
  assert.deepEqual(das.map((d) => [d.competencia, d.valorCentavos, d.valorAlterado, d.pagoEm]), [
    ['2026-10', 9000, true, '2026-12-19'], ['2026-11', 8605, false, null], ['2026-12', 8605, false, null],
  ]);
  // 20/12/2026 é domingo: lembrete na sexta 18/12, prazo final na segunda 21/12
  assert.deepEqual([das[1].pagarAte, das[1].prazoFinal], ['2026-12-18', '2026-12-21']);
  assert.equal(prazoFinalDas('2026-12-20', e.feriados, { prorrogaDiaUtil: false }), '2026-12-20');
});

test('estimativa mensal pode ficar fora do saldo', () => {
  const e = cenario();
  e.estimativas = [{ id: 'x', nome: 'Mercado', categoriaId: 'alimentacao', valorCentavos: 30000 }];
  const com = fluxoDiario(e, '2026-12-20').final;
  e.caixa.usarEstimativa = false;
  assert.ok(fluxoDiario(e, '2026-12-20').final > com);
});

test('totais por categoria em vários meses', () => {
  const t = totaisPorCategoria(cenario(), ['2026-12', '2027-01']);
  const carro = t.categorias.find((c) => c.id === 'carro');
  assert.deepEqual(carro.porMes, { '2026-12': 130000, '2027-01': 0 });
  assert.equal(t.categorias[0].id, 'carro');
  assert.equal(t.totalPorMes['2027-01'], 8605); // DAS de dezembro, vence 20/01
});

test('migração v6 → v7: categorias padrão antigas viram as novas; renomeadas ficam', () => {
  const v6 = {
    versao: 6,
    categorias: [
      { id: 'mercado', nome: 'Mercado', orcamentoCentavos: 50000 }, { id: 'lazer', nome: 'Lazer/Comida fora', orcamentoCentavos: 10000 },
      { id: 'hobby', nome: 'Meu hobby', orcamentoCentavos: null }, { id: 'outros', nome: 'Outros', orcamentoCentavos: null },
    ],
    lancamentos: [{ id: 'a', data: '2026-11-01', valorCentavos: 100, categoriaId: 'lazer', nota: '' }],
    estimativas: [{ id: 'e-gasolina', nome: 'Gasolina', categoriaId: 'transporte', valorCentavos: 1 }],
  };
  const d = migrar(v6);
  assert.equal(d.versao, VERSAO_ATUAL);
  assert.equal(d.lancamentos[0].categoriaId, 'alimentacao');
  assert.equal(d.lancamentos[0].forma, null);
  assert.equal(d.categorias.find((c) => c.id === 'alimentacao').orcamentoCentavos, 60000);
  assert.ok(d.categorias.some((c) => c.id === 'hobby' && c.nome === 'Meu hobby'));
  assert.equal(d.categorias.at(-1).id, 'outros');
  assert.equal(d.estimativas[0].categoriaId, 'combustivel');
  assert.deepEqual([d.cartao.diaVencimento, d.pessoas, d.dasValores], [20, [], {}]);
});

test('pacote "mesclar": acrescenta sem apagar e não duplica ao importar de novo', () => {
  const e = cenario();
  e.contrato.numeroOC = '999';
  const pacote = {
    app: 'painel-da-vida', tipo: 'mesclar',
    dados: {
      lancamentos: [{ id: 'g2', data: '2026-12-31', valorCentavos: 25000, categoriaId: 'viagem', nota: 'Viagem', forma: 'pix', parcelas: 1 },
        { id: 'novo', data: '2027-01-02', valorCentavos: 1000, categoriaId: 'outros', nota: 'x', forma: 'dinheiro', parcelas: 1 }],
      caixa: { reservaMinimaCentavos: 50000 },
      dasValores: { '2026-11': 8700 },
      medicoes: { '2026-12': { estado: 'nf_emitida', historico: { nf_emitida: '2026-12-15' } } },
    },
    remover: { dasPagos: ['2026-10'] },
  };
  const texto = JSON.stringify(pacote);
  assert.equal(lerArquivo(texto).tipo, 'mesclar');
  const a = mesclarPacote(e, lerArquivo(texto).pacote);
  const b = mesclarPacote(a, lerArquivo(texto).pacote);
  assert.equal(b.lancamentos.length, 4);
  assert.equal(b.lancamentos.find((l) => l.id === 'g2').valorCentavos, 25000);
  assert.equal(b.contrato.numeroOC, '999');
  assert.equal(b.caixa.saldoEm, '2026-12-19');
  assert.equal(b.caixa.reservaMinimaCentavos, 50000);
  assert.deepEqual(b.dasValores, { '2026-10': 9000, '2026-11': 8700 });
  assert.equal(b.dasPagos['2026-10'], undefined);
  assert.equal(b.medicoes['2026-12'].historico.nf_emitida, '2026-12-15');
  assert.equal(b.medicoes['2026-11'].estado, 'pago');
});

test('gasto "a confirmar" entra no saldo por padrão e sai quando desligado', () => {
  const e = cenario();
  e.lancamentos.find((l) => l.id === 'g2').status = 'pendente';
  const com = fluxoDiario(e, '2026-12-20');
  assert.ok(com.dias.find((d) => d.data === '2026-12-30').movimentos[0].pendente);
  e.caixa.incluirPendentes = false;
  assert.equal(fluxoDiario(e, '2026-12-20').final, com.final + 20000);
});

test('situação do lançamento: pela data, pago, a confirmar; cartão só pago após a última parcela', () => {
  const e = cenario();
  const [cartao, pix] = e.lancamentos;
  assert.equal(statusDoLancamento(pix, '2026-12-29', CARTAO), 'previsto');
  assert.equal(statusDoLancamento(pix, '2026-12-30', CARTAO), 'pago');
  assert.equal(statusDoLancamento(cartao, '2027-01-25', CARTAO), 'previsto');
  assert.equal(statusDoLancamento(cartao, '2027-02-20', CARTAO), 'pago');
  assert.equal(statusDoLancamento({ ...pix, status: 'pendente' }, '2027-01-01', CARTAO), 'pendente');
});

test('previsão de recebimento informada pelo usuário vale até o pagamento real', () => {
  const e = cenario();
  e.medicoes['2026-12'] = { mes: '2026-12', estado: 'nf_emitida', historico: {}, resumo: '', numeroNF: '', pagamentoInformado: '2027-01-15' };
  const r = recebimentos(e, '2026-12-21').find((x) => x.item === 2);
  assert.deepEqual([r.data, r.informado, r.maisCedo, r.maisTarde], ['2027-01-15', true, '2027-01-15', '2027-01-15']);
  e.medicoes['2026-12'].historico.pago = '2027-01-14';
  assert.equal(recebimentos(e, '2026-12-21').find((x) => x.item === 2).data, '2027-01-14');
});

test('próximo vencimento (fatura ou DAS) e entradas × saídas por mês', () => {
  const e = cenario();
  const r = resumoTopo(e, '2026-12-21');
  // DAS de nov (vence domingo 20/12, prazo 21/12) ainda não pago vem antes da fatura de 20/01
  assert.deepEqual([r.proximoVencimento.tipo, r.proximoVencimento.data], ['das', '2026-12-21']);
  e.dasPagos['2026-11'] = '2026-12-20';
  // depois de 20/12 a NF do item 2 precisa estar marcada (senão o app supõe que a janela foi perdida)
  e.medicoes['2026-12'] = { mes: '2026-12', estado: 'nf_emitida', historico: { nf_emitida: '2026-12-16' }, resumo: '', numeroNF: '2' };
  const r2 = resumoTopo(e, '2026-12-21');
  // 20/01: DAS de dez e a fatura no mesmo dia
  assert.deepEqual(r2.vencimentosNoMesmoDia.map((v) => v.tipo).sort(), ['das', 'fatura']);
  const m = entradasSaidasPorMes(e, '2026-12-21');
  assert.deepEqual(m.map((x) => x.mes), ['2026-12', '2027-01', '2027-02']);
  assert.equal(m[1].entradas, 200000);
  assert.equal(m[1].saidas, 30000 + 8605);
});

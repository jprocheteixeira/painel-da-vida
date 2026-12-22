import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoInicial } from '../src/storage/migracoes.js';
import { gerarItens } from '../src/dominio/oc.js';
import { resumoInicio, calendarioDoMes, proximosMovimentos } from '../src/dominio/resumo.js';
import { fluxoDiario } from '../src/dominio/caixa.js';

// Valores fictícios: saldo 1.000 em 19/12, itens de 2.000.
function cenario() {
  const e = estadoInicial();
  e.perfil.aberturaMei = '2026-10-03';
  Object.assign(e.contrato, {
    inicio: '2026-10-13', fim: '2027-04-15', dataEntradaOC: '2026-10-15',
    itensOC: gerarItens({ quantidade: 4, valorCentavos: 200000, primeiroDespacho: '2026-11-15' }),
  });
  e.medicoes['2026-11'] = { mes: '2026-11', estado: 'pago', historico: { nf_emitida: '2026-11-17', pago: '2026-12-16' }, resumo: '', numeroNF: '1', itemOC: 1 };
  e.medicoes['2026-12'] = { mes: '2026-12', estado: 'nf_emitida', historico: { nf_emitida: '2026-12-20' }, resumo: '', numeroNF: '2', itemOC: 2 };
  e.contas = [{ id: 'pj', nome: 'Conta', saldoCentavos: 100000 }];
  e.caixa.saldoEm = '2026-12-19';
  e.caixa.diarioAte = '2027-02-20';
  e.cartao = { nome: 'Cartão', diaFechamento: 17, diaVencimento: 20 };
  e.dasPagos = { '2026-10': '2026-12-19' };
  e.lancamentos = [
    { id: 'g1', data: '2026-12-18', valorCentavos: 60000, categoriaId: 'carro', nota: 'Peças', forma: 'cartao', parcelas: 2 },
    { id: 'g2', data: '2026-12-30', valorCentavos: 20000, categoriaId: 'viagem', nota: 'Viagem', forma: 'pix', parcelas: 1 },
  ];
  return e;
}

test('início: saldo hoje, menor saldo antes de receber e próximos movimentos', () => {
  const e = cenario();
  const r = resumoInicio(e, '2026-12-22');
  assert.equal(r.saldoHoje, 100000 - 8605); // DAS de nov (prorrogado para 21/12) já saiu
  assert.equal(r.proximoRecebimento.data, '2027-01-19');
  assert.deepEqual(r.menorAteReceber, { data: '2026-12-30', saldo: 100000 - 8605 - 20000 });
  assert.deepEqual(r.proximos.slice(0, 2).map((p) => [p.data, p.valorCentavos]), [
    ['2026-12-30', -20000], ['2027-01-19', 200000],
  ]);
  assert.equal(r.proximos[0].saldoDoDia, 100000 - 8605 - 20000);
  assert.equal(r.serie[0].data, '2026-12-22');
  assert.equal(r.gastoDoMes, 80000 + 8605 + 8605); // cartão: compra inteira no mês da compra; DAS de out e nov pagos em dez
});

test('proximosMovimentos respeita o limite e pula o passado', () => {
  const d = fluxoDiario(cenario(), '2026-12-22');
  assert.equal(proximosMovimentos(d, '2026-12-22', 2).length, 2);
  assert.ok(proximosMovimentos(d, '2026-12-22', 10).every((m) => m.data > '2026-12-22'));
});

test('calendário do mês: movimentos por dia e saldos de início e fim', () => {
  const e = cenario();
  const jan = calendarioDoMes(e, '2026-12-22', '2027-01');
  assert.equal(jan.dias.length, 31);
  assert.equal(jan.saldoInicio, 100000 - 8605 - 20000);
  const dia19 = jan.dias.find((d) => d.data === '2027-01-19');
  assert.equal(dia19.entradas, 200000);
  const dia20 = jan.dias.find((d) => d.data === '2027-01-20');
  assert.equal(dia20.saidas, -30000 - 8605);
  assert.equal(jan.saldoFim, jan.saldoInicio + 200000 - 30000 - 8605);
  assert.deepEqual([jan.entradas, jan.saidas], [200000, 38605]);
  // mês do saldo informado: sem saldo de início; dias antes do saldo mostram os movimentos sem saldo
  const dez = calendarioDoMes(e, '2026-12-22', '2026-12');
  assert.equal(dez.saldoInicio, null);
  assert.equal(dez.dias.find((d) => d.data === '2026-12-16').entradas, 200000);
  assert.equal(dez.dias.find((d) => d.data === '2026-12-16').saldo, null);
  assert.equal(dez.dias.find((d) => d.data === '2026-12-22').hoje, true);
});

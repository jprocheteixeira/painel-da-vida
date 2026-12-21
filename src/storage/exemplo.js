// DADOS DE EXEMPLO, só para demonstração: pessoa, empresa e números fictícios.
// O estado fica marcado com meta.exemplo = true e some pelo botão "Apagar dados de exemplo".

import { intervaloDias, somarDias, mesDe, somarMeses, primeiroDiaDoMes } from '../utils/datas.js';
import { ehDiaSugerido, DIA } from '../dominio/contrato.js';
import { gerarItens } from '../dominio/oc.js';
import { estadoInicial } from './migracoes.js';

export function estadoDeExemplo(hoje) {
  const estado = estadoInicial();
  const inicio = primeiroDiaDoMes(somarMeses(mesDe(hoje), -1));
  estado.meta.exemplo = true;
  estado.perfil = { nome: 'Pessoa Exemplo', cnpj: '00.000.000/0001-00', aberturaMei: inicio };
  Object.assign(estado.contrato, {
    inicio,
    fim: somarDias(primeiroDiaDoMes(somarMeses(mesDe(hoje), 5)), -1),
    tomador: 'Empresa Exemplo S.A. (fictícia)',
    cnpjTomador: '00.000.000/0002-00',
    emailDanfse: 'notas@exemplo.invalid',
    emailXml: 'xml@exemplo.invalid',
    numeroOC: '',
    codigoItemOC: 'EX0000001',
    dataEntradaOC: inicio,
    itensOC: gerarItens({ quantidade: 6, valorCentavos: 250000, primeiroDespacho: `${mesDe(hoje)}-15` }),
  });
  // marca como trabalhados os dias sugeridos até ontem, com uma folga no meio
  const ontem = somarDias(hoje, -1);
  const sugeridos = intervaloDias(inicio, ontem).filter((d) => ehDiaSugerido(d, estado.contrato, estado.feriados));
  sugeridos.forEach((d, i) => { estado.marcas[d] = i === 4 ? DIA.FOLGA : DIA.TRABALHADO; });
  estado.contas[0].saldoCentavos = 42000;
  estado.contas[1].saldoCentavos = 185050;
  estado.caixa.saldoEm = hoje;
  const mesAtual = mesDe(hoje);
  const mesPassado = somarMeses(mesAtual, -1);
  estado.recorrencias = [
    { id: 'r1', descricao: 'Aluguel (exemplo)', valorCentavos: 65000, dia: 10, inicio: `${mesPassado}-01`, fim: null, categoriaId: 'familia' },
    { id: 'r2', descricao: 'Celular (exemplo)', valorCentavos: 4990, dia: 15, inicio: `${mesPassado}-01`, fim: null, categoriaId: 'familia' },
  ];
  const valores = { 'e-aluguel': 65000, 'e-celular': 4990, 'e-mercado': 60000, 'e-gasolina': 35000, 'e-lazer': 25000 };
  estado.estimativas = estado.estimativas
    .filter((e) => e.id !== 'e-carro')
    .map((e) => ({ ...e, valorCentavos: valores[e.id] ?? null }));
  const gasto = (dia, mes, valor, categoriaId, nota, forma = 'pix', extra = {}) => ({
    id: `ex-${mes}-${dia}-${valor}`, data: `${mes}-${dia}`, valorCentavos: valor, categoriaId, nota, forma, parcelas: 1, ...extra,
  });
  estado.lancamentos = [
    gasto('03', mesPassado, 21890, 'alimentacao', 'Mercado do mês', 'debito'), gasto('12', mesPassado, 15000, 'combustivel', 'Gasolina'),
    gasto('18', mesPassado, 8700, 'alimentacao', 'Pizza'), gasto('25', mesPassado, 12340, 'alimentacao', ''),
    gasto('02', mesAtual, 24310, 'alimentacao', 'Mercado do mês', 'debito'), gasto('05', mesAtual, 16000, 'combustivel', 'Gasolina'),
    gasto('08', mesAtual, 4590, 'outros', 'Farmácia'), gasto('10', mesAtual, 13500, 'alimentacao', 'Cinema e lanche'),
    gasto('09', mesAtual, 90000, 'carro', 'Revisão do carro (exemplo)', 'cartao', { parcelas: 3 }),
    gasto('11', mesAtual, 80000, 'carro', 'Pneus (exemplo)', 'pessoa', { parcelas: 4, pessoaId: 'pe-ex' }),
  ].filter((g) => g.data <= hoje);
  estado.pessoas = [{ id: 'pe-ex', nome: 'Mãe', movimentos: [
    { id: 'm-ex', data: `${mesAtual}-01`, valorCentavos: 70000, descricao: 'Ajuda para uma conta (exemplo)' },
  ] }];
  estado.parcelamentos = [
    { id: 'p1', descricao: 'Fone (exemplo)', valorParcelaCentavos: 8990, parcelas: 5, primeiraData: `${mesPassado}-20`, categoriaId: 'outros' },
  ];
  estado.categorias.find((c) => c.id === 'alimentacao').orcamentoCentavos = 60000;
  estado.categorias.find((c) => c.id === 'combustivel').orcamentoCentavos = 20000;
  // item 1 (despacho no dia 15 deste mês): boletim já enviado
  estado.medicoes[mesAtual] = {
    mes: mesAtual,
    estado: 'boletim_enviado',
    historico: { boletim_enviado: somarDias(primeiroDiaDoMes(mesAtual), -1) },
    resumo: 'Organização da base de cadastros e conferência de controles (exemplo).',
    numeroNF: '',
  };
  return estado;
}

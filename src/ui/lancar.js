// Folha "lançar" (botão + no meio das abas): gasto em poucos toques, ou dinheiro entregue a uma pessoa.
// Também serve para editar um lançamento existente (abrirLancamento(ctx, id)).

import { formatarReais, lerReais, centavosParaCampo } from '../utils/dinheiro.js';
import { ehDataISO, ehMesISO, somarDias, nomeMes, formatarData } from '../utils/datas.js';
import { novoId, CATEGORIA_RESERVA } from '../dominio/gastos.js';
import { FORMAS, ehParcelavel, faturaDaCompra } from '../dominio/cartao.js';
import { html } from './util.js';
import { emojiCategoria } from './icones.js';

const dialogo = document.getElementById('lancar');
let ctxAtual = null;
let editandoId = null;
let ultimaCategoria = 'alimentacao';
let ultimaForma = 'pix';

const valorForma = (l) => (l.forma === 'pessoa' ? `pessoa:${l.pessoaId}` : l.forma || 'pix');

function opcoesForma(estado, atual) {
  const base = Object.entries(FORMAS).filter(([id]) => id !== 'pessoa')
    .map(([id, nome]) => html`<option value="${id}" ${html.cru(id === atual ? 'selected' : '')}>${nome}</option>`);
  const pessoas = estado.pessoas.map((p) => {
    const v = `pessoa:${p.id}`;
    return html`<option value="${v}" ${html.cru(v === atual ? 'selected' : '')}>Por ${p.nome} (usa o crédito)</option>`;
  });
  return [...base, ...pessoas].join('');
}

function render() {
  const { estado, hoje } = ctxAtual;
  const l = editandoId ? estado.lancamentos.find((x) => x.id === editandoId) : null;
  const cat = l?.categoriaId || (estado.categorias.some((c) => c.id === ultimaCategoria) ? ultimaCategoria : estado.categorias[0]?.id);
  const forma = l ? valorForma(l) : ultimaForma;
  const data = l?.data || hoje;
  const ontem = somarDias(hoje, -1);
  const pessoas = estado.pessoas;
  dialogo.innerHTML = html`
    <form class="folha-form" data-folha="salvar" autocomplete="off">
      <div class="folha-puxador" aria-hidden="true"></div>
      <div class="folha-topo">
        <h2 id="lancar-titulo">${l ? 'Editar gasto' : 'Novo lançamento'}</h2>
        <button type="button" class="btn btn-icone btn-fantasma" data-folha="fechar" aria-label="Fechar">✕</button>
      </div>
      ${html.cru(!l && pessoas.length ? html`<div class="segmento" role="radiogroup" aria-label="Tipo">
        <label><input type="radio" name="tipo" value="gasto" checked><span>Gasto</span></label>
        ${html.cru(pessoas.map((p) => html`<label><input type="radio" name="tipo" value="pessoa:${p.id}"><span>Dinheiro para ${p.nome}</span></label>`))}
      </div>` : '<input type="hidden" name="tipo" value="gasto">')}
      <label class="folha-valor"><span class="visualmente-oculto">Valor (R$)</span>
        <span class="folha-rs" aria-hidden="true">R$</span>
        <input type="text" name="valor" id="folha-valor" inputmode="decimal" placeholder="0,00" required value="${l ? centavosParaCampo(l.valorCentavos) : ''}"></label>
      <label class="campo"><span class="visualmente-oculto">Descrição</span>
        <input type="text" name="nota" placeholder="Descrição (ex.: mercado, almoço)" value="${l?.nota || ''}"></label>
      <fieldset class="folha-categorias so-gasto"><legend class="visualmente-oculto">Categoria</legend>
        ${html.cru(estado.categorias.map((c) => html`<label class="folha-cat">
          <input type="radio" name="categoria" value="${c.id}" ${html.cru(c.id === cat ? 'checked' : '')}>
          <span><i aria-hidden="true">${emojiCategoria(c.id)}</i>${c.nome.replace(/ do MEI \(DAS\)$/, ' (DAS)')}</span></label>`))}
      </fieldset>
      <div class="folha-linha">
        <span class="folha-rotulo">Quando</span>
        <div class="folha-datas">
          <label class="pilula"><input type="radio" name="quando" value="${hoje}" ${html.cru(data === hoje ? 'checked' : '')}><span>Hoje</span></label>
          <label class="pilula"><input type="radio" name="quando" value="${ontem}" ${html.cru(data === ontem ? 'checked' : '')}><span>Ontem</span></label>
          <input type="date" name="data" value="${data}" aria-label="Outra data">
        </div>
      </div>
      <label class="folha-linha so-gasto"><span class="folha-rotulo">Como pagou</span>
        <select name="forma">${html.cru(opcoesForma(estado, forma))}</select></label>
      <label class="folha-linha so-cartao"><span class="folha-rotulo">Parcelas</span>
        <input type="number" name="parcelas" min="1" max="48" value="${l?.parcelas || 1}"></label>
      <label class="folha-check so-gasto"><input type="checkbox" name="pendente" ${html.cru(l?.status === 'pendente' ? 'checked' : '')}>
        <span>A confirmar <small>(pode não acontecer; entra na conta mesmo assim)</small></span></label>
      <button class="btn btn-primario folha-salvar" type="submit">${l ? 'Salvar alteração' : 'Salvar'}</button>
      ${html.cru(l ? '<button class="btn btn-perigo-texto" type="button" data-folha="apagar">Apagar este gasto</button>' : '')}
    </form>`;
  atualizarVisibilidade();
}

function atualizarVisibilidade() {
  const f = dialogo.querySelector('form');
  if (!f) return;
  const tipo = f.querySelector('input[name="tipo"]:checked')?.value || f.elements.tipo?.value || 'gasto';
  const gasto = tipo === 'gasto';
  const forma = f.elements.forma?.value || '';
  for (const el of f.querySelectorAll('.so-gasto')) el.hidden = !gasto;
  for (const el of f.querySelectorAll('.so-cartao')) el.hidden = !gasto || !ehParcelavel(forma.split(':')[0]);
}

function salvar(form) {
  const ctx = ctxAtual;
  const f = form.elements;
  const valor = lerReais(f.valor.value);
  if (valor == null || valor <= 0) { ctx.avisar('Valor inválido. Use, por exemplo, 45,90.', true); f.valor.focus(); return; }
  const data = f.data.value;
  if (!ehDataISO(data)) { ctx.avisar('Data inválida.', true); return; }
  const tipo = form.querySelector('input[name="tipo"]:checked')?.value || f.tipo.value || 'gasto';
  const nota = f.nota.value.trim();
  if (tipo.startsWith('pessoa:')) {
    const pessoaId = tipo.slice(7);
    const p = ctx.estado.pessoas.find((x) => x.id === pessoaId);
    fechar();
    ctx.atualizar((e) => {
      e.pessoas.find((x) => x.id === pessoaId)?.movimentos.push({ id: novoId('m'), data, valorCentavos: valor, descricao: nota || `Dinheiro para ${p?.nome || 'pessoa'}` });
    }, { aviso: `Anotado: ${formatarReais(valor)} para ${p?.nome || 'a pessoa'} (vira crédito).` });
    return;
  }
  const categoriaId = form.querySelector('input[name="categoria"]:checked')?.value || CATEGORIA_RESERVA;
  const [forma, pessoaId = null] = f.forma.value.split(':');
  const parcelas = ehParcelavel(forma) ? Math.min(48, Math.max(1, Math.trunc(Number(f.parcelas.value)) || 1)) : 1;
  const anterior = editandoId ? ctx.estado.lancamentos.find((x) => x.id === editandoId) : null;
  const primeiraFatura = ehParcelavel(forma) && ehMesISO(anterior?.primeiraFatura || '') ? anterior.primeiraFatura : null;
  const status = f.pendente.checked ? 'pendente' : anterior?.status === 'pago' ? 'pago' : null;
  ultimaCategoria = categoriaId;
  ultimaForma = f.forma.value;
  const dados = { data, valorCentavos: valor, categoriaId, nota, forma, parcelas, primeiraFatura, pessoaId, status };
  const id = editandoId;
  const nomeCat = ctx.estado.categorias.find((c) => c.id === categoriaId)?.nome || 'Outros';
  const fatura = forma === 'cartao' ? ` · 1ª parcela na fatura de ${nomeMes(primeiraFatura || faturaDaCompra(data, ctx.estado.cartao), true)}` : '';
  const saldoEm = ctx.estado.caixa.saldoEm;
  const jaNoSaldo = saldoEm && data <= saldoEm && !ehParcelavel(forma) && forma !== 'pessoa'
    ? ` O saldo informado em ${formatarData(saldoEm).slice(0, 5)} já conta com ele; se não, atualize o saldo em Caixa.` : '';
  fechar();
  ctx.atualizar((e) => {
    const i = id ? e.lancamentos.findIndex((x) => x.id === id) : -1;
    if (i >= 0) e.lancamentos[i] = { ...e.lancamentos[i], ...dados };
    else e.lancamentos.push({ id: novoId('g'), ...dados });
  }, { aviso: `${id ? 'Alterado' : 'Salvo'}: ${formatarReais(valor)} em ${nomeCat}${parcelas > 1 ? ` (${parcelas}×)` : ''}${fatura}.${jaNoSaldo}` });
}

function apagar() {
  const ctx = ctxAtual;
  const l = ctx.estado.lancamentos.find((x) => x.id === editandoId);
  if (!l) return;
  const id = l.id;
  fechar();
  ctx.atualizar((e) => { e.lancamentos = e.lancamentos.filter((x) => x.id !== id); }, { aviso: `Apagado: ${l.nota || 'gasto'} (${formatarReais(l.valorCentavos)}).` });
}

function fechar() {
  editandoId = null;
  if (dialogo.open) dialogo.close();
}

/** Abre a folha: sem id = novo lançamento; com id = editar aquele gasto. */
export function abrirLancamento(ctx, id = null) {
  ctxAtual = ctx;
  editandoId = id && ctx.estado.lancamentos.some((l) => l.id === id) ? id : null;
  render();
  if (!dialogo.open) dialogo.showModal();
  setTimeout(() => dialogo.querySelector('#folha-valor')?.focus(), 30);
}

dialogo.addEventListener('submit', (ev) => {
  ev.preventDefault();
  salvar(ev.target);
});
dialogo.addEventListener('click', (ev) => {
  if (ev.target === dialogo) { fechar(); return; } // toque fora da folha
  const acao = ev.target.closest('[data-folha]')?.dataset.folha;
  if (acao === 'fechar') fechar();
  if (acao === 'apagar') apagar();
});
dialogo.addEventListener('change', (ev) => {
  const f = dialogo.querySelector('form');
  if (ev.target.name === 'quando') f.elements.data.value = ev.target.value;
  if (ev.target.name === 'data') for (const r of f.querySelectorAll('input[name="quando"]')) r.checked = r.value === ev.target.value;
  atualizarVisibilidade();
});
dialogo.addEventListener('close', () => { editandoId = null; });

// Mês: calendário com o que entra e sai em cada dia (toque no dia) ou a lista, como um extrato.

import { mesDe, somarMeses, nomeMes, formatarDataCurta, diaDaSemana, dataPorExtenso, ehMesISO } from '../../utils/datas.js';
import { formatarReais } from '../../utils/dinheiro.js';
import { calendarioDoMes } from '../../dominio/resumo.js';
import { html } from '../util.js';
import { linhaMovimento } from './inicio.js';

let modo = 'calendario';
let diaEscolhido = null;

function mesDaRota(ctx) {
  const m = ctx.rota.params[0];
  return ehMesISO(m) ? m : mesDe(ctx.hoje);
}

export function titulo(ctx) {
  const m = mesDaRota(ctx);
  return nomeMes(m).replace(/^./, (c) => c.toUpperCase());
}

/** "R$ 2.600" quando redondo; no calendário, sem "R$" e abreviado (2,6 mil). */
function compacto(c) {
  const v = Math.abs(c) / 100;
  if (v >= 1000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return Math.round(v).toLocaleString('pt-BR');
}

export function render(ctx) {
  const { estado, hoje } = ctx;
  const mes = mesDaRota(ctx);
  const cal = calendarioDoMes(estado, hoje, mes);
  if (!diaEscolhido || mesDe(diaEscolhido) !== mes) {
    diaEscolhido = mesDe(hoje) === mes ? hoje : (cal.dias.find((d) => d.movimentos.length) || cal.dias[0]).data;
  }
  const nome = nomeMes(mes).replace(/^./, (c) => c.toUpperCase());
  const anterior = somarMeses(mes, -1);
  const seguinte = somarMeses(mes, 1);
  return html`
    <div class="mes-cabecalho">
      <a class="btn btn-icone btn-fantasma" href="#/mes/${anterior}" aria-label="Mês anterior">‹</a>
      <h1>${nome.replace(/ de \d{4}$/, '')} <span>${mes.slice(0, 4)}</span></h1>
      <a class="btn btn-icone btn-fantasma" href="#/mes/${seguinte}" aria-label="Mês seguinte">›</a>
    </div>
    <section class="mes-numeros" aria-label="Resumo do mês">
      <div><span>Entra</span><b class="${cal.entradas ? 'valor-bom' : ''}">${formatarReais(cal.entradas)}</b></div>
      <div><span>Sai</span><b>${formatarReais(cal.saidas)}</b></div>
      <div><span>${cal.saldoFim == null ? 'Saldo' : mes < mesDe(hoje) ? 'Terminou com' : 'Termina com'}</span>
        <b class="${cal.saldoFim != null && cal.saldoFim < estado.caixa.reservaMinimaCentavos ? 'valor-ruim' : ''}">${cal.saldoFim == null ? '—' : formatarReais(cal.saldoFim)}</b></div>
    </section>
    <div class="segmento" role="tablist" aria-label="Ver como">
      <button type="button" role="tab" aria-selected="${modo === 'calendario'}" data-acao="modoMes" data-modo="calendario">Calendário</button>
      <button type="button" role="tab" aria-selected="${modo === 'lista'}" data-acao="modoMes" data-modo="lista">Lista</button>
    </div>
    ${html.cru(modo === 'calendario' ? calendario(cal, hoje) + detalheDia(cal, hoje) : lista(cal, hoje))}
    <p class="subtitulo mes-nota">Só o dinheiro que entra e sai da conta. Compras no cartão aparecem na fatura; as de outra pessoa,
      no saldo com ela. ${estado.caixa.saldoEm ? `Saldo contado a partir de ${formatarDataCurta(estado.caixa.saldoEm)}.` : ''}</p>`;
}

function calendario(cal, hoje) {
  const vazios = diaDaSemana(cal.dias[0].data); // 0 = domingo
  const celulas = [...Array(vazios)].map(() => '<span class="cal-dia cal-vazio" aria-hidden="true"></span>');
  for (const d of cal.dias) {
    const liquido = d.entradas + d.saidas;
    const temMov = d.movimentos.length > 0;
    const classe = ['cal-dia', d.hoje ? 'cal-hoje' : '', d.data === diaEscolhido ? 'cal-escolhido' : '', d.futuro ? '' : 'cal-passado'].join(' ');
    celulas.push(html`<button type="button" class="${classe}" data-acao="escolherDia" data-data="${d.data}"
      aria-pressed="${d.data === diaEscolhido}" aria-label="${dataPorExtenso(d.data)}${temMov ? `: ${liquido >= 0 ? 'entra' : 'sai'} ${formatarReais(Math.abs(liquido))}` : ''}">
      <b>${Number(d.data.slice(8))}</b>
      ${html.cru(temMov ? `<small class="${liquido > 0 ? 'valor-bom' : ''}">${liquido > 0 ? '+' : liquido < 0 ? '−' : ''}${compacto(liquido)}</small>` : '')}
      ${html.cru(d.movimentos.some((m) => m.pendente) ? '<i class="cal-pendente" aria-hidden="true"></i>' : '')}
    </button>`);
  }
  return html`<section class="cartao cal" aria-label="Calendário">
    <div class="cal-semana" aria-hidden="true"><span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span></div>
    <div class="cal-grade">${html.cru(celulas)}</div>
  </section>`;
}

function detalheDia(cal, hoje) {
  const d = cal.dias.find((x) => x.data === diaEscolhido);
  if (!d) return '';
  const titulo = dataPorExtenso(d.data).replace(/ de \d{4}$/, '');
  return html`<section class="cartao lista-mov" aria-live="polite" aria-labelledby="t-dia">
    <h2 id="t-dia">${titulo.replace(/^./, (c) => c.toUpperCase())}${html.cru(d.saldo != null ? ` <span class="subtitulo">saldo no fim do dia <b class="num">${formatarReais(d.saldo)}</b></span>` : '')}</h2>
    ${html.cru(d.movimentos.length
      ? html`<ul>${html.cru(d.movimentos.map((m) => linhaMovimento(m, hoje, { data: false })))}</ul>`
      : `<p class="vazio">Nada entra nem sai ${d.data === hoje ? 'hoje' : 'neste dia'}.</p>`)}
  </section>`;
}

function lista(cal, hoje) {
  const dias = cal.dias.filter((d) => d.movimentos.length);
  if (!dias.length) return '<section class="cartao"><p class="vazio">Nada entra nem sai neste mês.</p></section>';
  return dias.map((d) => html`
    <div class="lista-dia"><span>${formatarDataCurta(d.data)} · ${dataPorExtenso(d.data).split(',')[0]}</span>
      ${html.cru(d.saldo != null ? `<span>saldo <b class="num">${formatarReais(d.saldo)}</b></span>` : '')}</div>
    <section class="cartao lista-mov lista-mov-compacta"><ul>${html.cru(d.movimentos.map((m) => linhaMovimento(m, hoje, { data: false })))}</ul></section>`).join('');
}

export const acoes = {
  modoMes(el, ev, ctx) {
    modo = el.dataset.modo === 'lista' ? 'lista' : 'calendario';
    ctx.atualizar(() => {}, {});
  },
  escolherDia(el, ev, ctx) {
    diaEscolhido = el.dataset.data;
    ctx.atualizar(() => {}, {});
  },
  editarGasto: (el, ev, ctx) => ctx.abrirLancamento(el.dataset.id),
};

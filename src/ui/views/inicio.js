// Início: "quanto eu tenho e quanto vou ter" em uma frase, o gráfico dos próximos dias, blocos de atalho,
// os próximos movimentos e só os avisos que pedem ação agora. O detalhe fica no Caixa e em "Prazos".

import { formatarData, formatarDataCurta, nomeSemana, diferencaDias, dataPorExtenso } from '../../utils/datas.js';
import { formatarReais } from '../../utils/dinheiro.js';
import { resumoInicio } from '../../dominio/resumo.js';
import { tarefasAutomaticas, proximosPrazos, linhaDoTempo } from '../../dominio/prazos.js';
import { itemDoDia } from '../../dominio/oc.js';
import { indiceEstado } from '../../dominio/medicao.js';
import { proximoBackup } from '../../storage/backup.js';
import { mesDe } from '../../utils/datas.js';
import { html } from '../util.js';
import { emojiMovimento } from '../icones.js';
import {
  saudacao, emDias, rotuloUrgencia, botaoPrazo, lembreteBackup, acoes as acoesPainel,
} from './painel.js';
import { faixaExemplo } from './pj.js';

export function titulo() {
  return 'Início';
}

const reais = (c) => formatarReais(c);
/** "R$ 1.122" sem centavos quando redondo (frases e blocos); o valor exato aparece nas listas. */
function curto(c) {
  return Math.abs(c) % 100 === 0 ? formatarReais(c).replace(/,00$/, '') : formatarReais(c);
}

export function render(ctx) {
  const { estado, hoje } = ctx;
  const nome = estado.perfil.nome ? estado.perfil.nome.split(' ')[0] : '';
  const cabecalho = html`<div class="inicio-cabecalho"><p class="inicio-oi">${saudacao()}${nome ? `, ${nome}` : ''} 👋</p>
    <p class="inicio-data">${dataPorExtenso(hoje)}</p></div>`;

  if (!estado.contrato.inicio && !estado.caixa.saldoEm && !estado.lancamentos.length) {
    return html`${html.cru(cabecalho)}
      <section class="cartao vazio-grande">
        <h2>Vamos começar</h2>
        <ol class="passos">
          <li>Se você já usa o Painel em outro aparelho, traga os dados em <a href="#/ajustes">Ajustes → Dados e backup</a>.</li>
          <li>Ou informe seu saldo de hoje em <a href="#/caixa">Caixa</a> e lance os gastos no botão <b>+</b>.</li>
          <li>Trabalha como PJ? Configure o contrato e os itens da OC em <a href="#/ajustes">Ajustes</a>.</li>
        </ol>
        <div class="linha-acoes"><a class="btn btn-primario" href="#/ajustes">Abrir Ajustes</a>
          <button type="button" class="btn" data-acao="carregarExemplo">Ver com dados de exemplo</button></div>
      </section>`;
  }

  const r = resumoInicio(estado, hoje);
  return html`
    ${html.cru(cabecalho)}
    ${html.cru(estado.meta.exemplo ? faixaExemplo() : '')}
    ${html.cru(frase(r, hoje))}
    ${html.cru(avisos(ctx))}
    ${html.cru(r.informado ? grafico(r, hoje) : '')}
    ${html.cru(blocos(ctx, r))}
    ${html.cru(proximos(r, hoje))}
    <nav class="inicio-mais" aria-label="Mais detalhes">
      <a href="#/caixa"><span>📈</span> Caixa completo <small>gráficos, faturas, DAS, simulador</small></a>
      <a href="#/painel"><span>🗓️</span> Prazos e pendências <small>14 dias, OC, lista de pendências</small></a>
    </nav>`;
}

// ---------- frase do topo ----------

function frase(r, hoje) {
  if (!r.informado) {
    return html`<section class="inicio-frase">
      <p>Quanto você tem hoje na conta?</p>
      <a class="btn btn-primario" href="#/caixa">Informar meu saldo</a>
      <small>Com o saldo, o app mostra quanto você vai ter em cada dia.</small></section>`;
  }
  const rec = r.proximoRecebimento;
  const menor = r.menorAteReceber;
  const ruim = menor.saldo < r.reserva;
  const partes = [];
  if (rec) {
    partes.push(html`Até o dinheiro cair em <b>${formatarDataCurta(rec.data)}</b>, o mais baixo que fica é
      <b class="${ruim ? 'valor-ruim' : ''}">${curto(menor.saldo)}</b>${menor.data > hoje ? ` (${formatarDataCurta(menor.data)})` : ''}.`);
  } else {
    partes.push(html`Nos próximos dias, o mais baixo que fica é <b class="${ruim ? 'valor-ruim' : ''}">${curto(menor.saldo)}</b>
      em ${formatarDataCurta(menor.data)}.`);
  }
  return html`<section class="inicio-frase" aria-label="Resumo">
    <p class="inicio-saldo"><span>Você tem <a class="link-discreto" href="#/caixa">atualizar</a></span> <b class="${r.saldoHoje < 0 ? 'valor-ruim' : ''}">${reais(r.saldoHoje)}</b></p>
    <p>${html.cru(partes.join(' '))}</p>
    ${html.cru(ruim ? html`<p class="inicio-alerta">⚠ Fica abaixo da sua reserva de ${curto(r.reserva)}.</p>` : '')}
  </section>`;
}

// ---------- avisos que pedem ação (até 7 dias) ----------

function avisos(ctx) {
  const { estado, hoje } = ctx;
  const backup = proximoBackup(estado, hoje);
  const tarefaBackup = backup ? [{ id: `backup:${backup}`, origem: 'backup', data: backup, titulo: 'Fazer o backup do mês' }] : [];
  const lista = proximosPrazos([...tarefasAutomaticas(estado, hoje), ...tarefaBackup]
    .sort((a, b) => a.data.localeCompare(b.data)), hoje, 7);
  const backupAgora = lembreteBackup(ctx);
  if (!lista.length) return backupAgora;
  return html`<section class="cartao inicio-avisos" aria-labelledby="t-avisos">
    <h2 id="t-avisos">Para fazer <span class="subtitulo">próximos 7 dias</span></h2>
    <ul class="lista-prazos">${html.cru(lista.map((t) => html`
      <li class="prazo prazo--${t.urgencia}">
        <span class="prazo-data"><small>${nomeSemana(t.data, true)}</small>${formatarDataCurta(t.data)}</span>
        <span class="prazo-titulo">${t.titulo}${html.cru(t.valorCentavos && t.origem.startsWith('das') ? ` · <span class="num">${formatarReais(t.valorCentavos)}</span>` : '')}
          <small>${rotuloUrgencia(t, hoje)}</small></span>
        ${html.cru(botaoPrazo(t))}
      </li>`))}</ul>
  </section>`;
}

// ---------- gráfico do saldo (linha em degraus) ----------

function grafico(r, hoje) {
  const pts = r.serie;
  if (pts.length < 2) return '';
  const W = Math.round(Math.min(700, Math.max(320, (globalThis.innerWidth || 390) - 60))); const H = 120; const P = { t: 12, b: 20, l: 4, r: 4 };
  const valores = [...pts.map((p) => p.saldo), r.reserva, 0];
  let min = Math.min(...valores); let max = Math.max(...valores);
  if (max === min) max = min + 1;
  const x = (i) => P.l + (i / (pts.length - 1)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - (v - min) / (max - min)) * (H - P.t - P.b);
  let d = `M${x(0).toFixed(1)} ${y(pts[0].saldo).toFixed(1)}`;
  pts.forEach((p, i) => { if (i) d += ` H${x(i).toFixed(1)} V${y(p.saldo).toFixed(1)}`; });
  const iMenor = pts.findIndex((p) => p.data === r.menorAteReceber.data);
  const recebe = pts.map((p, i) => (p.entradas > 0 ? i : -1)).filter((i) => i >= 0);
  const rotulos = [0, ...recebe].filter((i, k, a) => a.indexOf(i) === k)
    .map((i) => `<text x="${Math.min(x(i), W - 30).toFixed(1)}" y="${H - 4}">${i === 0 ? 'hoje' : formatarDataCurta(pts[i].data)}</text>`).join('');
  const ultimo = pts.at(-1);
  return html`<a class="cartao inicio-grafico" href="#/caixa" aria-label="Saldo previsto até ${formatarData(ultimo.data)}. Abrir o caixa completo.">
    <div class="inicio-grafico-topo"><h2>Saldo previsto</h2><span>até ${formatarDataCurta(ultimo.data)}: <b>${curto(ultimo.saldo)}</b></span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">
      <line class="g-reserva" x1="0" x2="${W}" y1="${y(r.reserva).toFixed(1)}" y2="${y(r.reserva).toFixed(1)}"/>
      ${html.cru(min < 0 ? `<line class="g-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>` : '')}
      <path class="g-linha" d="${d}"/>
      ${html.cru(recebe.map((i) => `<path class="g-recebe" d="M${x(i).toFixed(1)} ${(y(pts[i].saldo) - 5).toFixed(1)} l-4 -7 h8z"/>`).join(''))}
      ${html.cru(iMenor >= 0 ? `<circle class="${r.menorAteReceber.saldo < r.reserva ? 'g-menor-ruim' : 'g-menor'}" cx="${x(iMenor).toFixed(1)}" cy="${y(r.menorAteReceber.saldo).toFixed(1)}" r="4"/>` : '')}
      ${html.cru(rotulos)}
    </svg>
    <p class="inicio-legenda"><span class="leg-reserva"></span> reserva ${curto(r.reserva)} · <span class="leg-recebe">▼</span> recebimento</p>
  </a>`;
}

// ---------- blocos ----------

function blocos(ctx, r) {
  const { estado, hoje } = ctx;
  const itens = [];
  const rec = r.proximoRecebimento;
  if (rec) {
    itens.push(html`<a class="bloco" href="#/pj"><span class="bloco-rot">💼 Recebe</span><b>${curto(rec.valorCentavos)}</b>
      <small>${formatarDataCurta(rec.data)} · ${emDias(diferencaDias(hoje, rec.data))}</small></a>`);
  }
  const v = r.proximoVencimento;
  if (v) {
    const mesmos = r.vencimentosNoMesmoDia;
    const total = mesmos.reduce((s, x) => s + x.valorCentavos, 0);
    const oque = mesmos.map((x) => (x.tipo === 'das' ? 'DAS' : 'fatura')).join(' + ');
    itens.push(html`<a class="bloco" href="#/mes/${mesDe(v.data)}"><span class="bloco-rot">💳 Paga</span><b>${curto(total)}</b>
      <small>${formatarDataCurta(v.data)} · ${oque}</small></a>`);
  }
  itens.push(html`<a class="bloco" href="#/gastos"><span class="bloco-rot">🧾 Gastou no mês</span><b>${curto(r.gastoDoMes)}</b>
    <small>ver por categoria</small></a>`);
  for (const [i, p] of r.pessoas.slice(0, 1).entries()) {
    const devo = p.devo > 0;
    itens.push(html`<a class="bloco" href="#/caixa"><span class="bloco-rot">🤝 Com ${estado.pessoas[i].nome}</span>
      <b class="${devo ? 'valor-ruim' : ''}">${devo ? `− ${curto(p.devo)}` : curto(p.sobra)}</b>
      <small>${devo ? 'você deve' : p.sobra ? 'de crédito' : 'tudo usado'}</small></a>`);
  }
  const trabalho = blocoTrabalho(estado, hoje);
  return html`<section class="blocos" aria-label="Atalhos">${html.cru(itens)}${html.cru(trabalho)}</section>`;
}

function blocoTrabalho(estado, hoje) {
  if (!estado.contrato.inicio) return '';
  const item = itemDoDia(estado.contrato, hoje);
  const { contrato, feriados, marcas, medicoes } = estado;
  const tarefa = tarefasAutomaticas(estado, hoje).find((t) => t.origem === 'pj' && t.data >= hoje)
    || tarefasAutomaticas(estado, hoje).find((t) => t.origem?.startsWith('pj'));
  const linha = item ? linhaDoTempo({ contrato, feriados, marcas, medicoes }, hoje).find((l) => l.item.n === item.n) : null;
  const etapa = linha ? indiceEstado(linha.medicao.estado) : 0;
  return html`<a class="bloco bloco-largo" href="#/pj">
    <span class="bloco-rot">📋 Trabalho${item ? ` · item ${item.n}` : ''}</span>
    <b class="bloco-texto">${tarefa ? `${tarefa.titulo.replace(/ \(.*\)$/, '')}` : 'Nada pendente agora'}</b>
    <small>${tarefa ? `até ${formatarDataCurta(tarefa.data)} · ${emDias(diferencaDias(hoje, tarefa.data))}` : ''}</small>
    ${html.cru(linha ? `<span class="mini-etapas" aria-label="Etapa ${etapa + 1} de 5">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < etapa ? 'feita' : i === etapa ? 'atual' : ''}"></i>`).join('')}</span>` : '')}
  </a>`;
}

// ---------- próximos movimentos ----------

function proximos(r, hoje) {
  if (!r.informado || !r.proximos.length) return '';
  return html`<section class="cartao lista-mov" aria-labelledby="t-prox">
    <h2 id="t-prox">Próximos <a class="link-discreto" href="#/mes">ver o mês</a></h2>
    <ul>${html.cru(r.proximos.map((m) => linhaMovimento(m, hoje)))}</ul>
  </section>`;
}

/** Uma linha de movimento (também usada no Mês). */
export function linhaMovimento(m, hoje, { data = true, acao = true } = {}) {
  const entrada = m.valorCentavos > 0;
  const editar = acao && m.lancamentoId ? `data-acao="editarGasto" data-id="${m.lancamentoId}" role="button" tabindex="0"` : '';
  const detalhe = [data ? `${formatarDataCurta(m.data)}${m.data > hoje && diferencaDias(hoje, m.data) <= 7 ? ` · ${emDias(diferencaDias(hoje, m.data))}` : ''}` : '', m.detalhe || ''].filter(Boolean).join(' · ');
  return html`<li class="mov" ${html.cru(editar)}>
    <span class="mov-ic" aria-hidden="true">${emojiMovimento(m)}</span>
    <span class="mov-meio"><b>${limpar(m.descricao)}${html.cru(m.pendente ? ' <span class="etiqueta-pendente">a confirmar</span>' : '')}</b>
      <small>${detalhe}</small></span>
    <span class="mov-valor ${entrada ? 'valor-bom' : ''}">${entrada ? '+ ' : '− '}${formatarReais(Math.abs(m.valorCentavos))}</span>
  </li>`;
}

function limpar(desc) {
  return String(desc).replace(/^Recebimento PJ · /, 'Recebe · ').replace(/^DAS do MEI \(comp\. (\d\d)\/(\d{4})\)$/, 'DAS do MEI · $1/$2');
}

export const acoes = {
  ...acoesPainel,
  editarGasto: (el, ev, ctx) => ctx.abrirLancamento(el.dataset.id),
};

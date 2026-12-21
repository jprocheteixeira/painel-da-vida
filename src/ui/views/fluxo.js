// Partes da tela Caixa para o fluxo pessoal: resumo do topo, saldo dia a dia, mínimo antes de receber,
// faturas do cartão e saldo com outra pessoa (ex.: a mãe).

import {
  formatarData, nomeMes, nomeSemana, mesDe, ehDataISO, diferencaDias,
} from '../../utils/datas.js';
import { formatarReais, lerReais, centavosParaCampo } from '../../utils/dinheiro.js';
import {
  resumoTopo, fluxoDiario, minimosAntesDeReceber, faturasComAlerta, recebimentos, fimDoDiario, entradasSaidasPorMes,
} from '../../dominio/caixa.js';
import { saldoComPessoa } from '../../dominio/pessoas.js';
import { dividirParcelas } from '../../dominio/cartao.js';
import { novoId } from '../../dominio/gastos.js';
import { html, icone } from '../util.js';
import { linhaSaldoDiaria, barrasAgrupadas } from '../graficos.js';

const curta = (iso) => formatarData(iso).slice(0, 5);
const emDias = (n) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n < 0 ? `há ${-n} dias` : `em ${n} dias`);

// ---------- resumo do topo ----------

export function resumoKpis(estado, hoje) {
  const r = resumoTopo(estado, hoje);
  const reserva = estado.caixa.reservaMinimaCentavos;
  const informado = Boolean(estado.caixa.saldoEm);
  const tom = (v) => (!informado ? '' : v < reserva ? 'kpi-ruim' : 'kpi-bom');
  const rec = r.proximoRecebimento;
  const venc = r.proximoVencimento;
  const pessoa = r.pessoas[0];
  return html`
    <section class="bento bento-5" aria-label="Resumo do caixa">
      <article class="kpi kpi-destaque ${tom(r.saldoHoje)}">
        <p class="kpi-rotulo">Saldo hoje</p>
        <p class="kpi-valor">${formatarReais(r.saldoHoje)}</p>
        <p class="kpi-detalhe">${html.cru(informado ? html`menor previsto: <strong class="num ${r.menor.saldo < reserva ? 'valor-ruim' : ''}">${formatarReais(r.menor.saldo)}</strong> em ${curta(r.menor.data)} · em ${curta(r.final.data)}: <strong class="num">${formatarReais(r.final.saldo)}</strong>` : 'informe o saldo em Contas e parâmetros')}</p>
      </article>
      <article class="kpi">
        <p class="kpi-rotulo">Próximo recebimento</p>
        <p class="kpi-valor">${rec ? formatarReais(rec.valorCentavos) : '—'}</p>
        <p class="kpi-detalhe">${rec ? `item ${rec.item} · ${formatarData(rec.data)} (${emDias(diferencaDias(hoje, rec.data))})${rec.maisCedo !== rec.maisTarde ? ` · entre ${curta(rec.maisCedo)} e ${curta(rec.maisTarde)}` : ''}` : 'nada previsto'}</p>
      </article>
      <article class="kpi ${venc?.tipo === 'fatura' && venc.fatura.acimaDasEntradas ? 'kpi-ruim' : ''}">
        <p class="kpi-rotulo">Próximo vencimento</p>
        <p class="kpi-valor">${venc ? formatarReais(r.vencimentosNoMesmoDia.reduce((a, v) => a + v.valorCentavos, 0)) : '—'}</p>
        <p class="kpi-detalhe">${venc ? `${r.vencimentosNoMesmoDia.map((v) => (v.tipo === 'das' ? `DAS ${v.competencia.slice(5)}/${v.competencia.slice(0, 4)}` : `fatura (${v.fatura.itens.length} ${v.fatura.itens.length === 1 ? 'item' : 'itens'})`)).join(' + ')} · ${formatarData(venc.data)} (${emDias(diferencaDias(hoje, venc.data))})` : 'nada a pagar'}</p>
      </article>
      <article class="kpi ${pessoa ? (pessoa.devo ? 'kpi-ruim' : '') : ''}">
        <p class="kpi-rotulo">${pessoa ? `Saldo com ${pessoa.pessoa.nome.toLowerCase() === 'mãe' ? 'a mãe' : pessoa.pessoa.nome}` : 'Saldo com outra pessoa'}</p>
        <p class="kpi-valor">${pessoa ? formatarReais(pessoa.devo ? -pessoa.devo : pessoa.sobra) : '—'}</p>
        <p class="kpi-detalhe">${pessoa ? (pessoa.devo ? 'você deve a ela' : `de crédito, de ${formatarReais(pessoa.entregue)}`) : 'cadastre em “Saldo com…” abaixo'}</p>
      </article>
      <article class="kpi">
        <p class="kpi-rotulo">Reserva mínima</p>
        <p class="kpi-valor">${formatarReais(reserva)}</p>
        <p class="kpi-detalhe">abaixo disso fica vermelho</p>
      </article>
    </section>`;
}

// ---------- dia a dia ----------

const ROTULO_ORIGEM = {
  pj: 'recebimento', das: 'DAS', cartao: 'cartão', pessoa: 'família', gasto: 'gasto', fixo: 'fixo',
  parcela: 'parcela', previsto: 'estimativa',
};

export function cartaoDiario(estado, hoje) {
  const d = fluxoDiario(estado, hoje);
  const reserva = estado.caixa.reservaMinimaCentavos;
  const recs = recebimentos(estado, hoje).map((r) => r.data);
  const grafico = linhaSaldoDiaria({
    dias: d.dias, limite: reserva, menor: d.menor, recebimentos: recs, hoje,
    titulo: `Saldo dia a dia de ${formatarData(d.inicio)} a ${formatarData(d.ate)}`,
  });
  const comMov = d.dias.filter((x, i) => i === 0 || x.movimentos.length);
  const linhas = comMov.flatMap((dia, i) => {
    if (i === 0 && !dia.movimentos.length) {
      return [html`<tr class="linha-saldo-inicial"><td class="num">${curta(dia.data)}</td><td colspan="3">Saldo informado</td>
        <td class="dir num">${formatarReais(dia.saldo)}</td></tr>`];
    }
    return dia.movimentos.map((mv, k) => {
      const ultimo = k === dia.movimentos.length - 1;
      const abaixo = ultimo && dia.saldo < reserva;
      const ehMenor = ultimo && dia.data === d.menor.data;
      return html`<tr class="${dia.previsto ? 'linha-prevista' : ''} ${ehMenor ? 'linha-menor' : ''}">
        <td class="num">${html.cru(k === 0 ? html`${curta(dia.data)} <small class="subtitulo">${nomeSemana(dia.data, true)}</small>` : '')}</td>
        <td>${mv.descricao}${html.cru(mv.detalhe ? html`<br><small class="subtitulo">${mv.detalhe}</small>` : '')}</td>
        <td><span class="etiqueta">${ROTULO_ORIGEM[mv.origem] || mv.origem}</span>${html.cru(mv.pendente ? ' <span class="etiqueta etiqueta-pendente">a confirmar</span>' : '')}</td>
        <td class="dir num ${mv.valorCentavos > 0 ? 'valor-bom' : ''}">${formatarReais(mv.valorCentavos, { sinal: true })}</td>
        <td class="dir num ${abaixo ? 'valor-alerta' : ''}">${html.cru(ultimo ? `${abaixo ? icone('alerta', 'ic ic-p') : ''}${formatarReais(dia.saldo)}${ehMenor ? ' <small>(menor)</small>' : ''}` : '')}</td>
      </tr>`;
    });
  });
  return html`
    <section class="cartao cartao-largo" aria-labelledby="t-diario">
      <h2 id="t-diario">Saldo dia a dia <span class="subtitulo">${formatarData(d.inicio)} a ${formatarData(d.ate)}</span></h2>
      <div class="legenda" aria-hidden="true"><span><i class="l-linha"></i>Saldo</span><span><i class="l-recebimento"></i>Recebimento</span>
        <span><i class="l-limite"></i>Reserva mínima</span></div>
      ${html.cru(grafico)}
      <p class="subtitulo">Ponto mais baixo: <strong class="num ${d.menor.saldo < reserva ? 'valor-ruim' : ''}">${formatarReais(d.menor.saldo)}</strong>
        em ${formatarData(d.menor.data)}. Saldo em ${formatarData(d.ate)}: <strong class="num">${formatarReais(d.final)}</strong>.
        Mude o período em “Contas e parâmetros”.</p>
      ${html.cru(cartaoMinimos(estado, hoje, d))}
      <details class="secao" open><summary>Movimentos dia a dia (${comMov.length - 1} ${comMov.length - 1 === 1 ? 'dia' : 'dias'} com movimento)</summary>
        <div class="tabela-rolagem"><table class="tabela tabela-diario">
          <thead><tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Tipo</th>
            <th scope="col" class="dir">Valor</th><th scope="col" class="dir">Saldo</th></tr></thead>
          <tbody>${html.cru(linhas)}</tbody>
        </table></div>
        <p class="subtitulo">Linhas mais claras são previstas. Recebimento sem data real usa a previsão do contrato (NF no dia
          ${estado.contrato.diaEmissaoPrevisto} + ${estado.contrato.prazoPagamentoDias} dias); marque a NF e o pagamento em Trabalho PJ.</p>
      </details>
    </section>`;
}

function cartaoMinimos(estado, hoje, diario) {
  const lista = minimosAntesDeReceber(estado, hoje, diario);
  if (!lista.length) return '';
  const reserva = estado.caixa.reservaMinimaCentavos;
  return html`
    <h3 class="rotulo" style="margin-top:14px">Saldo mínimo antes de cada recebimento</h3>
    <div class="tabela-rolagem"><table class="tabela">
      <thead><tr><th scope="col">Recebimento</th><th scope="col" class="dir">Menor saldo antes</th><th scope="col" class="dir">Folga sobre a reserva</th><th scope="col" class="dir">Depois de receber</th></tr></thead>
      <tbody>${html.cru(lista.map((x) => {
        const folga = x.menor.saldo - reserva;
        return html`<tr>
          <th scope="row">Item ${x.recebimento.item} · ${formatarData(x.recebimento.data)}<br><small class="subtitulo">${formatarReais(x.recebimento.valorCentavos)} · ${emDias(x.diasAte)}${x.recebimento.real ? '' : ' (previsto)'}</small></th>
          <td class="dir num ${x.menor.saldo < reserva ? 'valor-alerta' : ''}">${formatarReais(x.menor.saldo)}<br><small class="subtitulo">em ${curta(x.menor.data)}</small></td>
          <td class="dir num ${folga < 0 ? 'valor-ruim' : 'valor-bom'}">${formatarReais(folga, { sinal: true })}</td>
          <td class="dir num">${x.saldoDepois == null ? '—' : formatarReais(x.saldoDepois)}</td>
        </tr>`;
      }))}</tbody>
    </table></div>`;
}

// ---------- entradas × saídas por mês ----------

export function cartaoEntradasSaidas(estado, hoje) {
  const linhas = entradasSaidasPorMes(estado, hoje);
  const grafico = barrasAgrupadas({
    linhas, titulo: 'Entradas e saídas por mês',
    series: [
      { nome: 'Entradas', chave: 'entradas', cor: '--serie-2', previsto: (l) => l.previsto },
      { nome: 'Saídas', chave: 'saidas', cor: '--serie-1', previsto: (l) => l.previsto },
    ],
  });
  return html`
    <section class="cartao" aria-labelledby="t-es">
      <h2 id="t-es">Entradas × saídas por mês</h2>
      <div class="legenda" aria-hidden="true"><span><i style="background:var(--serie-2)"></i>Entradas</span><span><i style="background:var(--serie-1)"></i>Saídas</span></div>
      ${html.cru(grafico)}
      <div class="tabela-rolagem"><table class="tabela">
        <thead><tr><th scope="col">Mês</th><th scope="col" class="dir">Entradas</th><th scope="col" class="dir">Saídas</th><th scope="col" class="dir">Diferença</th><th scope="col" class="dir">Saldo no fim</th></tr></thead>
        <tbody>${html.cru(linhas.map((l) => html`<tr><th scope="row">${nomeMes(l.mes, true)}</th>
          <td class="dir num">${formatarReais(l.entradas)}</td><td class="dir num">${formatarReais(l.saidas)}</td>
          <td class="dir num ${l.entradas - l.saidas < 0 ? 'valor-ruim' : 'valor-bom'}">${formatarReais(l.entradas - l.saidas, { sinal: true })}</td>
          <td class="dir num">${formatarReais(l.saldoFinal)}</td></tr>`))}</tbody>
      </table></div>
      <p class="subtitulo">Só o período do saldo dia a dia; o primeiro mês começa no dia do saldo informado. Barras apagadas têm valores previstos.</p>
    </section>`;
}

// ---------- faturas do cartão ----------

export function cartaoFaturas(estado, hoje) {
  const d = fluxoDiario(estado, hoje);
  const lista = faturasComAlerta(estado, hoje, mesDe(d.inicio), mesDe(d.ate));
  const nomeCat = (id) => estado.categorias.find((c) => c.id === id)?.nome || 'Outros';
  const comItens = lista.filter((f) => f.itens.length);
  const blocos = (comItens.length ? comItens : lista.slice(0, 1)).map((f) => html`
    <li class="fatura ${f.acimaDasEntradas ? 'fatura-acima' : ''}">
      <div class="fatura-topo">
        <span><strong>${nomeMes(f.mes)}</strong><br><small class="subtitulo">vence ${nomeSemana(f.vencimento, true)}, ${formatarData(f.vencimento)}</small></span>
        <strong class="num">${formatarReais(f.totalCentavos)}</strong>
      </div>
      ${html.cru(f.itens.length ? html`<ul class="fatura-itens">${html.cru(f.itens.map((i) => html`<li>
        <span>${i.descricao} <small class="subtitulo">${i.total > 1 ? `${i.n}/${i.total}` : 'à vista'} · ${nomeCat(i.categoriaId)} · compra ${curta(i.dataCompra)}</small></span>
        <span class="num">${formatarReais(i.valorCentavos)}</span></li>`))}</ul>` : '<p class="vazio">Nada nesta fatura.</p>')}
      <p class="subtitulo">Entra no mês: <span class="num">${formatarReais(f.entradasCentavos)}</span>${html.cru(f.saldoNoVencimento != null ? html` · saldo no vencimento: <span class="num ${f.saldoNoVencimento < estado.caixa.reservaMinimaCentavos ? 'valor-ruim' : ''}">${formatarReais(f.saldoNoVencimento)}</span>` : '')}</p>
      ${html.cru(f.acimaDasEntradas ? html`<p class="valor-ruim">${html.cru(icone('alerta', 'ic ic-p'))} A fatura passa do que entra no mês (${formatarReais(f.totalCentavos - f.entradasCentavos)} a mais).</p>` : '')}
    </li>`);
  const c = estado.cartao;
  return html`
    <section class="cartao" aria-labelledby="t-faturas">
      <h2 id="t-faturas">Faturas · ${c.nome}</h2>
      <p class="subtitulo">Fecha dia ${c.diaFechamento}, vence dia ${c.diaVencimento} (mude em Contas e parâmetros). Lance a compra em
        <a href="#/gastos">Gastos</a> com a forma “Cartão de crédito”, o valor total e as parcelas.</p>
      <ul class="lista-faturas">${html.cru(blocos)}</ul>
    </section>`;
}

// ---------- saldo com outra pessoa ----------

export function cartaoPessoas(estado, hoje) {
  const blocos = estado.pessoas.map((p, ip) => {
    const s = saldoComPessoa(estado, p, hoje);
    const pct = s.entregue ? Math.min(100, (s.usado / s.entregue) * 100) : (s.usado ? 100 : 0);
    const movs = s.movimentos.map((m) => html`<li class="linha-mov">
      <label class="campo"><span class="visualmente-oculto">Data</span><input type="date" value="${m.data}" data-ao-mudar="movData" data-pessoa="${ip}" data-id="${m.id}"></label>
      <label class="campo"><span class="visualmente-oculto">Descrição</span><input type="text" value="${m.descricao || ''}" data-ao-mudar="movDescricao" data-pessoa="${ip}" data-id="${m.id}"></label>
      <label class="campo"><span class="visualmente-oculto">Valor</span><input type="text" inputmode="decimal" value="${centavosParaCampo(m.valorCentavos)}" data-ao-mudar="movValor" data-pessoa="${ip}" data-id="${m.id}"></label>
      <button type="button" class="btn btn-icone btn-fantasma" data-acao="removerMov" data-pessoa="${ip}" data-id="${m.id}" aria-label="Apagar">${html.cru(icone('lixo'))}</button>
    </li>`);
    const usos = s.usos.map((u) => {
      const parcelas = dividirParcelas(u.valorCentavos, u.parcelas || 1);
      return html`<tr class="${u.data > hoje ? 'linha-prevista' : ''}">
        <td class="num">${curta(u.data)}</td>
        <td>${u.nota || 'Compra'}${html.cru(u.data > hoje ? ' <span class="etiqueta">previsto</span>' : '')}</td>
        <td class="dir num">${formatarReais(u.valorCentavos)}</td>
        <td class="dir num">${parcelas.length > 1 ? `${parcelas.length}× ${formatarReais(parcelas[1])}${parcelas[0] !== parcelas[1] ? '*' : ''}` : 'à vista'}</td>
      </tr>`;
    });
    return html`
      <div class="pessoa">
        <div class="pessoa-topo">
          <label class="campo"><span class="visualmente-oculto">Nome</span><input type="text" value="${p.nome}" data-ao-mudar="pessoaNome" data-pessoa="${ip}"></label>
          <button type="button" class="btn btn-pequeno btn-fantasma" data-acao="removerPessoa" data-pessoa="${ip}">Remover</button>
        </div>
        <dl class="numeros-pessoa">
          <div><dt>Crédito (dinheiro que dei)</dt><dd class="num">${formatarReais(s.entregue)}</dd></div>
          <div><dt>Já usado</dt><dd class="num">${formatarReais(s.usado)}</dd></div>
          <div class="${s.devo ? 'valor-ruim' : 'valor-bom'}"><dt>${s.devo ? 'Eu devo a ela' : 'Sobra de crédito'}</dt><dd class="num">${formatarReais(s.devo || s.sobra)}</dd></div>
        </dl>
        <div class="progresso progresso-grande ${s.devo ? 'progresso-estourado' : ''}" role="img" aria-label="Usado ${Math.round(pct)}% do crédito"><span style="width:${pct.toFixed(0)}%"></span></div>
        ${html.cru(s.devo ? html`<p class="valor-ruim">${html.cru(icone('alerta', 'ic ic-p'))} As compras passaram do crédito em ${formatarReais(s.devo)}.
          Quando pagar a diferença, lance abaixo como “Dinheiro que dei” (sai do seu caixa nesse dia).</p>` : '')}
        <p class="rotulo" style="margin-top:12px">O que ${p.nome.toLowerCase() === 'mãe' ? 'ela' : p.nome} pagou para mim</p>
        ${html.cru(usos.length ? html`<div class="tabela-rolagem"><table class="tabela">
          <thead><tr><th scope="col">Data</th><th scope="col">Item</th><th scope="col" class="dir">Valor</th><th scope="col" class="dir">Parcelas</th></tr></thead>
          <tbody>${html.cru(usos)}</tbody></table></div>`
          : html`<p class="vazio">Nada ainda. Em <a href="#/gastos">Gastos</a>, lance a compra com a forma “Cartão: ${p.nome}”.</p>`)}
        <p class="rotulo" style="margin-top:12px">Dinheiro que dei (sai do meu caixa)</p>
        <ul class="lista-movs">${html.cru(movs)}</ul>
        <form class="form-mov" data-ao-enviar="adicionarMov" data-pessoa="${ip}">
          <label class="campo"><span>Data</span><input type="date" name="data" value="${hoje}" required></label>
          <label class="campo"><span>Descrição</span><input type="text" name="descricao" placeholder="Ex.: pagar a diferença"></label>
          <label class="campo"><span>Valor (R$)</span><input type="text" name="valor" inputmode="decimal" required placeholder="0,00"></label>
          <button class="btn" type="submit">${html.cru(icone('mais'))} Lançar</button>
        </form>
      </div>`;
  });
  return html`
    <section class="cartao" aria-labelledby="t-pessoas">
      <h2 id="t-pessoas">Saldo com a família</h2>
      <p class="subtitulo">Dinheiro que você dá vira crédito; o que a pessoa paga para você (ex.: parcelado no cartão dela) vai
        consumindo esse crédito. Não é gasto nem empréstimo com juros. Passou do crédito? Aparece quanto você deve.</p>
      ${html.cru(blocos.join('') || '<p class="vazio">Ninguém cadastrado.</p>')}
      <form class="avancar-linha" style="margin-top:12px" data-ao-enviar="adicionarPessoa">
        <label class="campo"><span>Nova pessoa</span><input type="text" name="nome" required placeholder="Ex.: Mãe"></label>
        <button class="btn" type="submit">${html.cru(icone('mais'))} Adicionar</button>
      </form>
    </section>`;
}

// ---------- parâmetros do fluxo pessoal (vão dentro de "Contas e parâmetros") ----------

export function camposFluxo(estado, hoje) {
  const c = estado.cartao;
  return html`
    <p class="rotulo" style="margin-top:16px">Cartão de crédito</p>
    <div class="campos campos-3">
      <label class="campo"><span>Nome</span><input type="text" id="cartao-nome" value="${c.nome}" data-ao-mudar="cartaoNome"></label>
      <label class="campo"><span>Dia do fechamento</span><input type="number" min="1" max="31" id="cartao-fecha" value="${c.diaFechamento}" data-ao-mudar="cartaoDia" data-campo="diaFechamento"></label>
      <label class="campo"><span>Dia do vencimento</span><input type="number" min="1" max="31" id="cartao-vence" value="${c.diaVencimento}" data-ao-mudar="cartaoDia" data-campo="diaVencimento"></label>
    </div>
    <p class="rotulo" style="margin-top:16px">Saldo dia a dia</p>
    <div class="campos campos-2">
      <label class="campo"><span>Mostrar até</span><input type="date" id="diario-ate" value="${fimDoDiario(estado, hoje)}" data-ao-mudar="diarioAte">
        <small>Começa no dia do saldo informado.</small></label>
      <label class="campo campo-check"><input type="checkbox" id="incluir-pendentes" ${html.cru(estado.caixa.incluirPendentes !== false ? 'checked' : '')} data-ao-mudar="incluirPendentes">
        <span>Contar no saldo os gastos “a confirmar” (ex.: viagem ainda não decidida)</span></label>
      <label class="campo campo-check"><input type="checkbox" id="usar-estimativa" ${html.cru(estado.caixa.usarEstimativa !== false ? 'checked' : '')} data-ao-mudar="usarEstimativa">
        <span>Somar a estimativa mensal de gastos (Gastos → “Quanto você gasta por mês”) como mínimo do mês</span></label>
    </div>`;
}

// ---------- ações ----------

function lerValor(texto, ctx) {
  const v = lerReais(texto);
  if (v == null || v <= 0) { ctx.avisar('Valor inválido. Use, por exemplo, 1.300,00.', true); return null; }
  return v;
}

const pessoaDe = (e, el) => e.pessoas[Number(el.dataset.pessoa)];

export const acoesFluxo = {
  adicionarPessoa(form, ev, ctx) {
    const nome = form.elements.nome.value.trim();
    if (!nome) return;
    ctx.atualizar((e) => { e.pessoas.push({ id: novoId('pe'), nome, movimentos: [] }); }, { aviso: 'Pessoa adicionada.' });
  },
  pessoaNome(el, ev, ctx) {
    const nome = el.value.trim();
    if (!nome) return;
    ctx.atualizar((e) => { pessoaDe(e, el).nome = nome; }, { aviso: 'Salvo.' });
  },
  removerPessoa(el, ev, ctx) {
    const p = ctx.estado.pessoas[Number(el.dataset.pessoa)];
    if (!confirm(`Remover ${p.nome}? As compras lançadas no cartão dela passam para Pix.`)) return;
    ctx.atualizar((e) => {
      e.pessoas.splice(Number(el.dataset.pessoa), 1);
      e.lancamentos = e.lancamentos.map((l) => (l.forma === 'pessoa' && l.pessoaId === p.id ? { ...l, forma: 'pix', pessoaId: null } : l));
    }, { aviso: 'Removido.' });
  },
  adicionarMov(form, ev, ctx) {
    const f = form.elements;
    const valor = lerValor(f.valor.value, ctx);
    if (valor == null) return;
    if (!ehDataISO(f.data.value)) { ctx.avisar('Data inválida.', true); return; }
    ctx.atualizar((e) => {
      pessoaDe(e, form).movimentos.push({ id: novoId('m'), data: f.data.value, valorCentavos: valor, descricao: f.descricao.value.trim() });
    }, { aviso: `${formatarReais(valor)} lançado.` });
  },
  movData(el, ev, ctx) {
    if (!ehDataISO(el.value)) return;
    ctx.atualizar((e) => { pessoaDe(e, el).movimentos.find((m) => m.id === el.dataset.id).data = el.value; }, { aviso: 'Salvo.' });
  },
  movDescricao(el, ev, ctx) {
    ctx.atualizar((e) => { pessoaDe(e, el).movimentos.find((m) => m.id === el.dataset.id).descricao = el.value.trim(); }, { aviso: 'Salvo.' });
  },
  movValor(el, ev, ctx) {
    const v = lerValor(el.value, ctx);
    if (v == null) return;
    ctx.atualizar((e) => { pessoaDe(e, el).movimentos.find((m) => m.id === el.dataset.id).valorCentavos = v; }, { aviso: 'Salvo.' });
  },
  removerMov(el, ev, ctx) {
    if (!confirm('Apagar este lançamento?')) return;
    ctx.atualizar((e) => {
      const p = pessoaDe(e, el);
      p.movimentos = p.movimentos.filter((m) => m.id !== el.dataset.id);
    }, { aviso: 'Apagado.' });
  },
  cartaoNome(el, ev, ctx) {
    ctx.atualizar((e) => { e.cartao.nome = el.value.trim() || 'Cartão de crédito'; }, { aviso: 'Salvo.' });
  },
  cartaoDia(el, ev, ctx) {
    const dia = Number(el.value);
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) { ctx.avisar('Dia entre 1 e 31.', true); return; }
    ctx.atualizar((e) => { e.cartao[el.dataset.campo] = dia; }, { aviso: 'Salvo. As faturas foram recalculadas.' });
  },
  diarioAte(el, ev, ctx) {
    const base = ctx.estado.caixa.saldoEm || ctx.hoje;
    if (!ehDataISO(el.value) || el.value <= base) { ctx.avisar('Escolha uma data depois do saldo informado.', true); return; }
    ctx.atualizar((e) => {
      e.caixa.diarioAte = el.value;
      if (mesDe(el.value) > e.caixa.horizonte) e.caixa.horizonte = mesDe(el.value);
    }, { aviso: 'Salvo.' });
  },
  incluirPendentes(el, ev, ctx) {
    ctx.atualizar((e) => { e.caixa.incluirPendentes = el.checked; }, { aviso: el.checked ? 'Os gastos a confirmar entram no saldo.' : 'Os gastos a confirmar saíram do saldo.' });
  },
  previsaoRecebimento(el, ev, ctx) {
    const mes = el.dataset.mes;
    if (el.value && !ehDataISO(el.value)) return;
    ctx.atualizar((e) => {
      const m = e.medicoes[mes] || { mes, estado: 'trabalhando', historico: {}, resumo: '', numeroNF: '' };
      e.medicoes[mes] = { ...m, pagamentoInformado: el.value || null };
    }, { aviso: el.value ? `Previsão salva: ${formatarData(el.value)}.` : 'Voltou à previsão do contrato.' });
  },
  usarEstimativa(el, ev, ctx) {
    ctx.atualizar((e) => { e.caixa.usarEstimativa = el.checked; }, { aviso: el.checked ? 'A estimativa mensal entra no saldo.' : 'A estimativa mensal saiu do saldo.' });
  },
  valorDas(el, ev, ctx) {
    const comp = el.dataset.competencia;
    const texto = el.value.trim();
    const v = texto ? lerReais(texto) : null;
    if (texto && (v == null || v <= 0)) { ctx.avisar('Valor inválido.', true); return; }
    ctx.atualizar((e) => {
      const m = { ...e.dasValores };
      if (v == null || v === e.mei.valorDasCentavos) delete m[comp]; else m[comp] = v;
      e.dasValores = m;
    }, { aviso: 'Valor do DAS salvo.' });
  },
};

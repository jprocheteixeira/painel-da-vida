// Gastos: lançamento rápido, resumo por categoria, lançamentos do mês, fixos, parcelados e categorias.

import {
  ehMesISO, mesDe, somarMeses, nomeMes, rotuloCompetencia, formatarData, ehDataISO,
} from '../../utils/datas.js';
import { formatarReais, lerReais, centavosParaCampo } from '../../utils/dinheiro.js';
import {
  resumoDoMes, ocorrenciasParcelamento, parcelasPagas, novoId, CATEGORIA_RESERVA,
  totalEstimativa, estimativasPadrao, SUGESTOES_ESTIMATIVA, totaisPorCategoria,
} from '../../dominio/gastos.js';
import {
  FORMAS, ehParcelavel, parcelasDoLancamento, faturaDaCompra, statusDoLancamento, ROTULO_STATUS,
} from '../../dominio/cartao.js';
import { fimDoDiario } from '../../dominio/caixa.js';
import { intervaloMeses } from '../../utils/datas.js';
import { html, icone } from '../util.js';
import { faixaExemplo } from './pj.js';

function mesSelecionado(ctx) {
  const pedido = ctx.rota.params[0];
  return ehMesISO(pedido) ? pedido : mesDe(ctx.hoje);
}

export function titulo(ctx) {
  return `Gastos · ${rotuloCompetencia(mesSelecionado(ctx))}`;
}

const nomeCategoria = (estado, id) => estado.categorias.find((c) => c.id === id)?.nome || 'Outros';

export function render(ctx) {
  const { estado, hoje } = ctx;
  const mes = mesSelecionado(ctx);
  const r = resumoDoMes(estado, mes);
  const maior = r.categorias.find((c) => c.total > 0);
  const comOrcamento = r.categorias.filter((c) => c.orcamento != null);
  const orcado = comOrcamento.reduce((s, c) => s + c.orcamento, 0);
  const gastoOrcado = comOrcamento.reduce((s, c) => s + c.total, 0);
  const ativos = estado.parcelamentos.filter((p) => parcelasPagas(p, hoje) < p.parcelas);
  const tomVariacao = r.totalAnterior === 0 ? '' : r.variacao > 0 ? 'valor-ruim' : r.variacao < 0 ? 'valor-bom' : '';

  return html`
    <div class="cabecalho-pagina">
      <div class="navegador-mes">
        <a class="btn btn-icone" href="#/gastos/${somarMeses(mes, -1)}" aria-label="Mês anterior">${html.cru(icone('esquerda'))}</a>
        <h1>Gastos · ${nomeMes(mes)}</h1>
        <a class="btn btn-icone" href="#/gastos/${somarMeses(mes, 1)}" aria-label="Próximo mês">${html.cru(icone('direita'))}</a>
      </div>
      ${html.cru(mes !== mesDe(hoje) ? '<a class="btn btn-pequeno" href="#/gastos">Mês atual</a>' : '')}
    </div>
    ${html.cru(estado.meta.exemplo ? faixaExemplo() : '')}

    ${html.cru(cartaoLancar(estado, hoje, mes))}

    <section class="bento" aria-label="Resumo dos gastos">
      <article class="kpi kpi-destaque">
        <p class="kpi-rotulo">Gasto em ${nomeMes(mes).split(' de ')[0]}</p>
        <p class="kpi-valor">${formatarReais(r.total)}</p>
        <p class="kpi-detalhe">${html.cru(r.totalAnterior ? html`<span class="${tomVariacao}">${formatarReais(r.variacao, { sinal: true })}</span> em relação a ${nomeMes(somarMeses(mes, -1)).split(' de ')[0]}` : 'sem gastos no mês anterior')}</p>
      </article>
      <article class="kpi">
        <p class="kpi-rotulo">Maior categoria</p>
        <p class="kpi-valor">${maior ? maior.nome : '—'}</p>
        <p class="kpi-detalhe">${maior ? `${formatarReais(maior.total)} · ${Math.round(maior.fracao * 100)}% do mês` : 'nenhum gasto ainda'}</p>
      </article>
      <article class="kpi ${orcado ? (gastoOrcado > orcado ? 'kpi-ruim' : 'kpi-bom') : ''}">
        <p class="kpi-rotulo">Orçamento</p>
        <p class="kpi-valor">${orcado ? formatarReais(orcado - gastoOrcado) : '—'}</p>
        <p class="kpi-detalhe">${orcado ? (gastoOrcado > orcado ? 'acima do orçado' : `sobram de ${formatarReais(orcado)}`) : 'defina em “Categorias”'}</p>
      </article>
      <article class="kpi">
        <p class="kpi-rotulo">Parcelados ativos</p>
        <p class="kpi-valor">${ativos.length}</p>
        <p class="kpi-detalhe">${ativos.length ? `${formatarReais(ativos.reduce((s, p) => s + p.valorParcelaCentavos, 0))} por mês` : 'nenhum'}</p>
      </article>
    </section>

    <div class="grade grade-2">
      ${html.cru(cartaoLancamentos(estado, r, mes, hoje))}
      ${html.cru(cartaoCategorias(r))}
      ${html.cru(cartaoPeriodo(estado, hoje, mes))}
      ${html.cru(cartaoEstimativa(estado, r))}
      ${html.cru(cartaoFixos(estado))}
      ${html.cru(cartaoParcelados(estado, hoje))}
      ${html.cru(cartaoEditarCategorias(estado))}
    </div>`;
}

function opcoesCategoria(estado, selecionada) {
  return estado.categorias.map((c) =>
    `<option value="${c.id}" ${c.id === selecionada ? 'selected' : ''}>${c.nome.replace(/</g, '&lt;')}</option>`).join('');
}

// ---------- lançamento rápido (e edição) ----------

let ultimaCategoria = 'alimentacao';
let ultimaForma = 'pix';
let editandoId = null; // id do lançamento em edição no formulário

function opcoesForma(estado, atual) {
  const base = Object.entries(FORMAS).filter(([id]) => id !== 'pessoa')
    .map(([id, nome]) => `<option value="${id}" ${id === atual ? 'selected' : ''}>${nome}</option>`);
  const pessoas = estado.pessoas.map((p) => {
    const v = `pessoa:${p.id}`;
    return `<option value="${v}" ${v === atual ? 'selected' : ''}>Cartão: ${p.nome.replace(/</g, '&lt;')} (usa o crédito com ela)</option>`;
  });
  return [...base, ...pessoas].join('');
}

const valorForma = (l) => (l.forma === 'pessoa' ? `pessoa:${l.pessoaId}` : l.forma || 'pix');

function cartaoLancar(estado, hoje, mes) {
  const editando = editandoId ? estado.lancamentos.find((l) => l.id === editandoId) : null;
  if (editandoId && !editando) editandoId = null;
  const data = editando?.data || (mes === mesDe(hoje) ? hoje : `${mes}-01`);
  const catPadrao = estado.categorias.some((c) => c.id === ultimaCategoria) ? ultimaCategoria : estado.categorias[0]?.id;
  const cat = editando?.categoriaId || catPadrao;
  const forma = editando ? valorForma(editando) : ultimaForma;
  const chips = estado.categorias.map((c) => html`<label class="chip-check">
    <input type="radio" name="categoria" value="${c.id}" ${html.cru(c.id === cat ? 'checked' : '')}>
    <span>${c.nome}</span></label>`);
  return html`
    <section class="cartao cartao-lancar ${editando ? 'cartao-editando' : ''}" aria-labelledby="t-lancar" id="cartao-lancar">
      <h2 id="t-lancar">${html.cru(editando ? 'Editar lançamento' : 'Lançar gasto <span class="subtitulo">atalho: tecla <kbd>N</kbd></span>')}</h2>
      <form data-ao-enviar="lancar" class="form-lancar" autocomplete="off">
        <div class="lancar-linha lancar-linha-2">
          <label class="campo campo-nota"><span>Descrição</span><input type="text" name="nota" value="${editando?.nota || ''}" placeholder="Ex.: pneus, mercado do mês"></label>
          <label class="campo campo-valor"><span>Valor total (R$)</span>
            <input type="text" id="gasto-valor" name="valor" inputmode="decimal" placeholder="0,00" required value="${editando ? centavosParaCampo(editando.valorCentavos) : ''}"></label>
          <label class="campo"><span>Data</span><input type="date" name="data" value="${data}" required></label>
          <label class="campo"><span>Forma de pagamento</span><select name="forma">${html.cru(opcoesForma(estado, forma))}</select></label>
          <label class="campo"><span>Parcelas</span><input type="number" name="parcelas" min="1" max="48" value="${editando?.parcelas || 1}">
            <small>Cartão: nº de vezes</small></label>
          <label class="campo"><span>1ª fatura (opcional)</span><input type="month" name="primeiraFatura" value="${editando?.primeiraFatura || ''}">
            <small>Em branco: pelo fechamento</small></label>
          <label class="campo"><span>Situação</span><select name="status">
            <option value="" ${html.cru(!editando?.status ? 'selected' : '')}>Pela data (pago quando o dinheiro sair)</option>
            <option value="pago" ${html.cru(editando?.status === 'pago' ? 'selected' : '')}>Já pago</option>
            <option value="pendente" ${html.cru(editando?.status === 'pendente' ? 'selected' : '')}>A confirmar (pode não acontecer)</option>
          </select></label>
        </div>
        <fieldset class="chips-categoria"><legend class="visualmente-oculto">Categoria</legend>${html.cru(chips)}</fieldset>
        <div class="linha-acoes">
          <button class="btn btn-primario" type="submit">${html.cru(icone(editando ? 'check' : 'mais'))} ${editando ? 'Salvar alteração' : 'Lançar'}</button>
          ${html.cru(editando ? '<button class="btn" type="button" data-acao="cancelarEdicao">Cancelar</button>' : '')}
        </div>
        <small class="subtitulo">Data no futuro = previsto (entra na projeção do caixa). Cartão de crédito: as parcelas saem no
          vencimento de cada fatura. Cartão de outra pessoa: não sai do seu caixa, consome o saldo com ela (Caixa → Saldo com a família).</small>
      </form>
    </section>`;
}

// ---------- estimativa mensal ----------

function cartaoEstimativa(estado, r) {
  const total = totalEstimativa(estado.estimativas);
  const preenchidos = estado.estimativas.filter((e) => e.valorCentavos != null).length;
  const removidos = estimativasPadrao().filter((p) => !estado.estimativas.some((e) => e.id === p.id));
  const nomesUsados = new Set(estado.estimativas.map((e) => e.nome.toLowerCase()));
  const sugestoes = SUGESTOES_ESTIMATIVA.filter((s) => !nomesUsados.has(s.nome.toLowerCase()));
  const linhas = estado.estimativas.map((e, i) => html`<li class="linha-estimativa">
    <label for="est-${e.id}" class="est-nome">${e.nome}</label>
    <input type="text" id="est-${e.id}" inputmode="decimal" placeholder="R$ 0,00"
      value="${e.valorCentavos != null ? centavosParaCampo(e.valorCentavos) : ''}" data-ao-mudar="valorEstimativa" data-indice="${i}">
    <button type="button" class="btn btn-icone btn-fantasma btn-pequeno" data-acao="removerEstimativa" data-indice="${i}"
      aria-label="Excluir ${e.nome} (não tenho esse gasto)" title="Não tenho esse gasto">×</button>
  </li>`);
  const diferenca = r.total - total;
  return html`
    <section class="cartao" aria-labelledby="t-est">
      <h2 id="t-est">Quanto você gasta por mês <span class="subtitulo">estimativa</span></h2>
      <p class="subtitulo">Preencha um valor aproximado em cada item. Não tem esse gasto? Exclua no ×. A soma entra na projeção
        do caixa como o mínimo que sai por mês; o que você lança de verdade desconta dela.</p>
      <ul class="lista-estimativas">${html.cru(linhas)}</ul>
      ${html.cru(estado.perfil.aberturaMei ? html`<p class="nota-das">${html.cru(icone('check', 'ic ic-p'))} <strong>DAS do MEI (${formatarReais(estado.mei.valorDasCentavos)})</strong>
        já entra sozinho todo mês, com lembrete no Painel. Não precisa pôr aqui.</p>` : '')}
      <div class="adicionar-estimativa">
        <p class="adicionar-titulo">${html.cru(icone('mais'))} Adicionar um gasto seu</p>
        <form class="form-adicionar-estimativa" data-ao-enviar="adicionarEstimativa">
          <label class="campo"><span>O que é</span><input type="text" id="nova-estimativa" name="nome" required placeholder="Ex.: Corte de cabelo"></label>
          <label class="campo"><span>Valor por mês (R$)</span><input type="text" name="valor" inputmode="decimal" placeholder="0,00"></label>
          <label class="campo"><span>Categoria</span><select name="categoria">${html.cru(opcoesCategoria(estado, CATEGORIA_RESERVA))}</select></label>
          <button class="btn btn-primario" type="submit">${html.cru(icone('mais'))} Adicionar</button>
        </form>
        <small class="subtitulo">Gasto que não é todo mês (IPVA, seguro, presente de Natal)? Divida o valor do ano por 12.</small>
        ${html.cru(sugestoes.length ? html`<p class="rotulo" style="margin-top:10px">Sugestões (um toque adiciona):</p>
          <div class="sugestoes">${html.cru(sugestoes.map((s) => html`<button type="button" class="chip-sugestao" data-acao="adicionarSugestao"
            data-nome="${s.nome}" data-categoria="${s.categoriaId}">+ ${s.nome}</button>`))}</div>` : '')}
      </div>
      <div class="total-estimativa">
        <span>Total estimado · ${preenchidos} ${preenchidos === 1 ? 'item preenchido' : 'itens preenchidos'}</span>
        <strong class="num">${formatarReais(total)}<small class="subtitulo"> /mês</small></strong>
      </div>
      ${html.cru(total && r.total ? html`<p class="subtitulo">Neste mês você já tem ${formatarReais(r.total)} em gastos:
        <span class="${diferenca > 0 ? 'valor-ruim' : 'valor-bom'}">${diferenca > 0 ? `${formatarReais(diferenca)} acima` : `${formatarReais(-diferenca)} abaixo`}</span> da estimativa.</p>` : '')}
      ${html.cru(removidos.length ? html`<div class="linha-acoes"><button type="button" class="btn btn-fantasma btn-pequeno" data-acao="restaurarEstimativas">
        ${html.cru(icone('desfazer'))} Trazer de volta os itens excluídos (${removidos.length})</button></div>` : '')}
    </section>`;
}

// ---------- resumo por categoria ----------

function cartaoCategorias(r) {
  const comGasto = r.categorias.filter((c) => c.total > 0 || c.anterior > 0 || c.orcamento != null);
  const max = Math.max(1, ...comGasto.map((c) => Math.max(c.total, c.anterior, c.orcamento || 0)));
  const linhas = comGasto.map((c) => {
    const largura = (c.total / max) * 100;
    const marcaAnterior = (c.anterior / max) * 100;
    const marcaOrcamento = c.orcamento != null ? (c.orcamento / max) * 100 : null;
    const dif = c.total - c.anterior;
    const dica = `${c.nome}: ${formatarReais(c.total)} · mês anterior ${formatarReais(c.anterior)}`
      + (c.orcamento != null ? ` · orçamento ${formatarReais(c.orcamento)}` : '');
    return html`<li class="barra-cat ${c.acimaDoOrcamento ? 'acima' : ''}">
      <div class="barra-cat-topo">
        <span class="barra-cat-nome">${c.nome}</span>
        <span class="num barra-cat-valor">${formatarReais(c.total)}</span>
      </div>
      <div class="barra-trilho" data-dica="${dica}">
        <div class="barra-preenchida" style="width:${largura.toFixed(1)}%"></div>
        ${html.cru(c.anterior ? `<span class="marca-anterior" style="left:${marcaAnterior.toFixed(1)}%" title="Mês anterior"></span>` : '')}
        ${html.cru(marcaOrcamento != null ? `<span class="marca-orcamento" style="left:${Math.min(100, marcaOrcamento).toFixed(1)}%" title="Orçamento"></span>` : '')}
      </div>
      <div class="barra-cat-rodape">
        <span>${html.cru(c.anterior ? html`mês anterior ${formatarReais(c.anterior)} (<span class="${dif > 0 ? 'valor-ruim' : dif < 0 ? 'valor-bom' : ''}">${formatarReais(dif, { sinal: true })}</span>)` : 'sem gasto no mês anterior')}</span>
        ${html.cru(c.orcamento != null ? html`<span class="${c.acimaDoOrcamento ? 'valor-ruim' : 'valor-bom'}">${html.cru(c.acimaDoOrcamento ? icone('alerta', 'ic ic-p') : '')}${c.acimaDoOrcamento ? 'acima' : 'dentro'} do orçamento (${formatarReais(c.orcamento)})</span>` : '')}
      </div>
    </li>`;
  });
  return html`
    <section class="cartao" aria-labelledby="t-cat">
      <h2 id="t-cat">Por categoria</h2>
      ${html.cru(linhas.length ? html`
        <div class="legenda" aria-hidden="true"><span><i class="l-barra"></i>Este mês</span><span><i class="l-anterior"></i>Mês anterior</span><span><i class="l-orcamento"></i>Orçamento</span></div>
        <ul class="barras-cat">${html.cru(linhas)}</ul>` : '<p class="vazio">Nenhum gasto neste mês ainda.</p>')}
    </section>`;
}

// ---------- lista (tabela) ----------

const curta = (iso) => formatarData(iso).slice(0, 5);

function colunasPagamento(estado, i, hoje) {
  const l = i.lancamento;
  if (i.origem === 'manual') {
    const forma = l.forma === 'pessoa'
      ? `Cartão: ${estado.pessoas.find((p) => p.id === l.pessoaId)?.nome || 'outra pessoa'}`
      : FORMAS[l.forma] || '—';
    const status = statusDoLancamento(l, hoje, estado.cartao);
    if (!ehParcelavel(l.forma)) return { forma, parcelas: 'à vista', vencimento: curta(l.data), status };
    const ps = parcelasDoLancamento(l, estado.cartao);
    const parcelas = ps.length > 1 ? `${ps.length}× ${formatarReais(ps.at(-1).valorCentavos)}` : 'à vista';
    if (l.forma === 'pessoa') return { forma, parcelas, vencimento: 'crédito com ela', status };
    return { forma, parcelas, vencimento: ps.map((p) => curta(p.data)).join(', '), status };
  }
  const porData = i.data <= hoje ? 'pago' : 'previsto';
  if (i.origem === 'das') {
    const pago = estado.dasPagos?.[i.refId];
    return { forma: 'Guia DAS', parcelas: 'à vista', vencimento: curta(i.data), status: pago ? 'pago' : i.data < hoje ? 'atrasado' : 'previsto' };
  }
  if (i.origem === 'parcela') return { forma: '—', parcelas: i.descricao.match(/\((\d+\/\d+)\)$/)?.[1] || '', vencimento: curta(i.data), status: porData };
  return { forma: '—', parcelas: 'todo mês', vencimento: curta(i.data), status: porData };
}

function cartaoLancamentos(estado, r, mes, hoje) {
  const itens = [...r.itens].sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
  const linhas = itens.map((i) => {
    const c = colunasPagamento(estado, i, hoje);
    const futuro = c.status !== 'pago';
    const acoes = i.origem === 'manual'
      ? html`<button type="button" class="btn btn-icone btn-fantasma btn-pequeno" data-acao="editarLancamento" data-id="${i.refId}" aria-label="Editar">✎</button>
        <button type="button" class="btn btn-icone btn-fantasma btn-pequeno" data-acao="apagarLancamento" data-id="${i.refId}" aria-label="Apagar gasto de ${formatarReais(i.valorCentavos)} em ${formatarData(i.data)}">${html.cru(icone('lixo'))}</button>`
      : i.origem === 'das' && estado.dasPagos?.[i.refId]
        ? html`<button type="button" class="btn btn-icone btn-fantasma btn-pequeno" data-acao="desfazerDas" data-competencia="${i.refId}" aria-label="Desfazer pagamento do DAS" title="Pago em ${formatarData(estado.dasPagos[i.refId])} · desfazer">${html.cru(icone('desfazer'))}</button>`
        : i.origem === 'das'
          ? html`<a class="btn btn-pequeno" href="#/caixa" title="Marque como pago ou mude o valor em Caixa → DAS">DAS</a>`
          : '<span class="gasto-auto" title="Gerado automaticamente; edite no cartão de fixos ou parcelados">auto</span>';
    return html`<tr class="${futuro ? 'linha-prevista' : ''}">
      <td class="num">${curta(i.data)}</td>
      <td>${i.descricao || nomeCategoria(estado, i.categoriaId)}</td>
      <td>${nomeCategoria(estado, i.categoriaId)}</td>
      <td class="dir num">${formatarReais(i.valorCentavos)}</td>
      <td>${c.forma}</td>
      <td class="num">${c.parcelas}</td>
      <td class="num">${c.vencimento}</td>
      <td><span class="etiqueta etiqueta-${c.status}">${c.status === 'atrasado' ? 'Não pago' : ROTULO_STATUS[c.status]}</span></td>
      <td><div class="celula-acoes">${html.cru(acoes)}</div></td>
    </tr>`;
  });
  return html`
    <section class="cartao cartao-largo" aria-labelledby="t-lanc">
      <h2 id="t-lanc">Lançamentos de ${nomeMes(mes).split(' de ')[0]} <span class="subtitulo num">${r.itens.length} · ${formatarReais(r.total)}</span></h2>
      ${html.cru(linhas.length ? html`<div class="tabela-rolagem"><table class="tabela tabela-lancamentos">
        <thead><tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Categoria</th><th scope="col" class="dir">Valor</th>
          <th scope="col">Forma</th><th scope="col">Parcelas</th><th scope="col">Dinheiro sai em</th><th scope="col">Situação</th><th scope="col"><span class="visualmente-oculto">Ações</span></th></tr></thead>
        <tbody>${html.cru(linhas)}</tbody></table></div>
        <p class="subtitulo">Compra parcelada conta inteira no mês da compra (para saber quanto você gastou); as parcelas aparecem na
          fatura e no saldo dia a dia, em Caixa. ✎ edita.</p>` : '<p class="vazio">Nada lançado.</p>')}
    </section>`;
}

// ---------- por categoria: período e ano ----------

function cartaoPeriodo(estado, hoje, mes) {
  const inicio = mesDe(estado.caixa.saldoEm || hoje);
  const fim = mesDe(fimDoDiario(estado, hoje));
  const meses = intervaloMeses(inicio < mes ? inicio : mes, fim > mes ? fim : mes);
  const t = totaisPorCategoria(estado, meses);
  const ano = mes.slice(0, 4);
  const tAno = totaisPorCategoria(estado, intervaloMeses(`${ano}-01`, `${ano}-12`));
  const anoDe = (id) => tAno.categorias.find((c) => c.id === id)?.total || 0;
  const max = Math.max(1, ...t.categorias.map((c) => c.total));
  const barras = t.categorias.map((c) => html`<li class="barra-cat">
    <div class="barra-cat-topo"><span class="barra-cat-nome">${c.nome}</span><span class="num barra-cat-valor">${formatarReais(c.total)}</span></div>
    <div class="barra-trilho" data-dica="${c.nome}: ${formatarReais(c.total)} de ${nomeMes(meses[0], true)} a ${nomeMes(meses.at(-1), true)} (${Math.round((c.total / (t.total || 1)) * 100)}%)">
      <div class="barra-preenchida" style="width:${((c.total / max) * 100).toFixed(1)}%"></div></div>
  </li>`);
  const mc = (m) => nomeMes(m, true);
  return html`
    <section class="cartao cartao-largo" aria-labelledby="t-periodo">
      <h2 id="t-periodo">Por categoria · ${mc(meses[0])} a ${mc(meses.at(-1))}</h2>
      ${html.cru(t.categorias.length ? html`
        <p class="subtitulo">Gastei ${t.categorias.slice(0, 3).map((c) => `${formatarReais(c.total)} com ${c.nome.toLowerCase()}`).join(', ')} no período.</p>
        <ul class="barras-cat">${html.cru(barras)}</ul>
        <div class="tabela-rolagem"><table class="tabela tabela-categorias">
          <thead><tr><th scope="col">Categoria</th>${html.cru(meses.map((m) => `<th scope="col" class="dir">${mc(m)}</th>`))}
            <th scope="col" class="dir">Período</th><th scope="col" class="dir">Ano ${ano}</th></tr></thead>
          <tbody>${html.cru(t.categorias.map((c) => html`<tr><th scope="row">${c.nome}</th>
            ${html.cru(meses.map((m) => `<td class="dir num">${c.porMes[m] ? formatarReais(c.porMes[m]) : '—'}</td>`))}
            <td class="dir num"><strong>${formatarReais(c.total)}</strong></td><td class="dir num">${formatarReais(anoDe(c.id))}</td></tr>`))}</tbody>
          <tfoot><tr><th scope="row">Total</th>${html.cru(meses.map((m) => `<td class="dir num"><strong>${formatarReais(t.totalPorMes[m])}</strong></td>`))}
            <td class="dir num"><strong>${formatarReais(t.total)}</strong></td><td class="dir num"><strong>${formatarReais(tAno.total)}</strong></td></tr></tfoot>
        </table></div>
        <p class="subtitulo">Inclui o previsto (datas futuras). Dinheiro dado à família não é gasto e fica fora; o que ela pagou para você entra na categoria da compra.</p>`
        : '<p class="vazio">Nenhum gasto no período.</p>')}
    </section>`;
}

// ---------- fixos ----------

function cartaoFixos(estado) {
  const itens = estado.recorrencias.map((r, i) => html`<li>
    <span><strong>${r.descricao}</strong><br><small class="subtitulo">${nomeCategoria(estado, r.categoriaId)} · todo dia ${r.dia}${r.fim ? ` · até ${formatarData(r.fim)}` : ''}</small></span>
    <span class="num">${formatarReais(r.valorCentavos)}</span>
    <button type="button" class="btn btn-icone btn-fantasma" data-acao="removerFixo" data-indice="${i}" aria-label="Remover ${r.descricao}">${html.cru(icone('lixo'))}</button>
  </li>`);
  return html`
    <section class="cartao" aria-labelledby="t-fixos">
      <h2 id="t-fixos">Gastos fixos mensais</h2>
      ${html.cru(itens.length ? `<ul class="lista-fixos">${itens.join('')}</ul>` : '<p class="vazio">Aluguel, internet, celular e assinaturas: lance uma vez e eles entram todo mês.</p>')}
      <form class="form-fixo" data-ao-enviar="adicionarFixo">
        <label class="campo"><span>Descrição</span><input type="text" name="descricao" required placeholder="Ex.: Aluguel"></label>
        <label class="campo"><span>Valor (R$)</span><input type="text" name="valor" inputmode="decimal" required placeholder="0,00"></label>
        <label class="campo"><span>Dia</span><input type="number" name="dia" min="1" max="31" value="10" required></label>
        <label class="campo"><span>Categoria</span><select name="categoria">${html.cru(opcoesCategoria(estado, 'familia'))}</select></label>
        <label class="campo"><span>Até (opcional)</span><input type="date" name="fim"></label>
        <button class="btn btn-primario" type="submit">${html.cru(icone('mais'))} Adicionar</button>
      </form>
    </section>`;
}

// ---------- parcelados ----------

function cartaoParcelados(estado, hoje) {
  const itens = estado.parcelamentos.map((p, i) => {
    const pagas = parcelasPagas(p, hoje);
    const ult = ocorrenciasParcelamento(p).at(-1);
    return html`<li>
      <span><strong>${p.descricao}</strong><br><small class="subtitulo">${nomeCategoria(estado, p.categoriaId)} · ${pagas}/${p.parcelas} pagas · última em ${formatarData(ult.data)}</small>
        <span class="progresso" aria-hidden="true"><span style="width:${((pagas / p.parcelas) * 100).toFixed(0)}%"></span></span></span>
      <span class="num">${formatarReais(p.valorParcelaCentavos)}<small class="subtitulo"> /mês</small></span>
      <button type="button" class="btn btn-icone btn-fantasma" data-acao="removerParcelado" data-indice="${i}" aria-label="Remover ${p.descricao}">${html.cru(icone('lixo'))}</button>
    </li>`;
  });
  return html`
    <section class="cartao" aria-labelledby="t-parc">
      <h2 id="t-parc">Outros parcelados <span class="subtitulo">carnê, boleto</span></h2>
      <p class="subtitulo">Compra no cartão de crédito: lance em “Lançar gasto” com a forma “Cartão de crédito” (valor total e parcelas), para aparecer na fatura.</p>
      ${html.cru(itens.length ? `<ul class="lista-fixos">${itens.join('')}</ul>` : '<p class="vazio">Parcelas fora do cartão (carnê, boleto) geram as futuras sozinhas.</p>')}
      <form class="form-fixo" data-ao-enviar="adicionarParcelado">
        <label class="campo"><span>Descrição</span><input type="text" name="descricao" required placeholder="Ex.: Notebook"></label>
        <label class="campo"><span>Valor da parcela (R$)</span><input type="text" name="valor" inputmode="decimal" required placeholder="0,00"></label>
        <label class="campo"><span>Parcelas</span><input type="number" name="parcelas" min="2" max="72" value="10" required></label>
        <label class="campo"><span>Categoria</span><select name="categoria">${html.cru(opcoesCategoria(estado, CATEGORIA_RESERVA))}</select></label>
        <label class="campo"><span>1ª parcela</span><input type="date" name="primeira" value="${hoje}" required></label>
        <button class="btn btn-primario" type="submit">${html.cru(icone('mais'))} Adicionar</button>
      </form>
    </section>`;
}

// ---------- categorias ----------

function cartaoEditarCategorias(estado) {
  const linhas = estado.categorias.map((c, i) => html`<li class="linha-categoria">
    <label class="campo"><span class="visualmente-oculto">Nome da categoria</span>
      <input type="text" id="cat-nome-${c.id}" value="${c.nome}" data-ao-mudar="nomeCategoria" data-indice="${i}"></label>
    <label class="campo"><span class="visualmente-oculto">Orçamento mensal de ${c.nome}</span>
      <input type="text" id="cat-orc-${c.id}" inputmode="decimal" placeholder="sem orçamento" value="${c.orcamentoCentavos != null ? centavosParaCampo(c.orcamentoCentavos) : ''}" data-ao-mudar="orcamentoCategoria" data-indice="${i}"></label>
    <button type="button" class="btn btn-icone btn-fantasma" data-acao="removerCategoria" data-indice="${i}" aria-label="Remover categoria ${c.nome}"
      ${html.cru(c.id === CATEGORIA_RESERVA ? 'disabled title="“Outros” não pode ser removida"' : '')}>${html.cru(icone('lixo'))}</button>
  </li>`);
  return html`
    <section class="cartao" aria-labelledby="t-cats">
      <details class="secao">
        <summary><h2 id="t-cats">Categorias e orçamentos</h2></summary>
        <p class="subtitulo">Orçamento é opcional: deixe em branco para não ter limite. Gastos de uma categoria removida passam para “Outros”.</p>
        <div class="cabecalho-categorias rotulo"><span>Categoria</span><span>Orçamento/mês</span><span></span></div>
        <ul class="lista-categorias">${html.cru(linhas)}</ul>
        <form class="avancar-linha" style="margin-top:10px" data-ao-enviar="adicionarCategoria">
          <label class="campo"><span>Nova categoria</span><input type="text" name="nome" required placeholder="Ex.: Pet"></label>
          <button class="btn" type="submit">${html.cru(icone('mais'))} Adicionar</button>
        </form>
      </details>
    </section>`;
}

// ---------- ações ----------

function valorValido(texto, ctx) {
  const v = lerReais(texto);
  if (v == null || v <= 0) { ctx.avisar('Valor inválido. Use, por exemplo, 45,90.', true); return null; }
  return v;
}

export const acoes = {
  lancar(form, ev, ctx) {
    const f = form.elements;
    const valor = valorValido(f.valor.value, ctx);
    if (valor == null) { f.valor.focus(); return; }
    if (!ehDataISO(f.data.value)) { ctx.avisar('Data inválida.', true); return; }
    const categoriaId = form.querySelector('input[name="categoria"]:checked')?.value || CATEGORIA_RESERVA;
    const [forma, pessoaId = null] = f.forma.value.split(':');
    const parcelas = ehParcelavel(forma) ? Math.min(48, Math.max(1, Math.trunc(Number(f.parcelas.value)) || 1)) : 1;
    const primeiraFatura = ehParcelavel(forma) && ehMesISO(f.primeiraFatura.value) ? f.primeiraFatura.value : null;
    ultimaCategoria = categoriaId;
    ultimaForma = f.forma.value;
    const status = ['pago', 'pendente'].includes(f.status.value) ? f.status.value : null;
    const dados = { data: f.data.value, valorCentavos: valor, categoriaId, nota: f.nota.value.trim(), forma, parcelas, primeiraFatura, pessoaId, status };
    const id = editandoId;
    editandoId = null;
    const fatura = forma === 'cartao' ? ` · 1ª parcela na fatura de ${nomeMes(primeiraFatura || faturaDaCompra(dados.data, ctx.estado.cartao), true)}` : '';
    ctx.atualizar((e) => {
      const i = id ? e.lancamentos.findIndex((x) => x.id === id) : -1;
      if (i >= 0) e.lancamentos[i] = { ...e.lancamentos[i], ...dados };
      else e.lancamentos.push({ id: novoId('g'), ...dados });
    }, { aviso: `${id ? 'Alterado' : 'Lançado'}: ${formatarReais(valor)} em ${nomeCategoria(ctx.estado, categoriaId)}${parcelas > 1 ? ` (${parcelas}×)` : ''}${fatura}.` });
    if (!id) document.getElementById('gasto-valor')?.focus();
  },

  editarLancamento(el, ev, ctx) {
    const l = ctx.estado.lancamentos.find((x) => x.id === el.dataset.id);
    if (!l) return;
    editandoId = l.id;
    if (mesDe(l.data) !== mesSelecionado(ctx)) { ctx.ir(`#/gastos/${mesDe(l.data)}`); } else ctx.atualizar(() => {}, {});
    setTimeout(() => {
      document.getElementById('cartao-lancar')?.scrollIntoView({ block: 'start' });
      document.getElementById('gasto-valor')?.focus({ preventScroll: true });
    }, 0);
  },

  cancelarEdicao(el, ev, ctx) {
    editandoId = null;
    ctx.atualizar(() => {}, {});
  },

  apagarLancamento(el, ev, ctx) {
    const id = el.dataset.id;
    const l = ctx.estado.lancamentos.find((x) => x.id === id);
    if (!l || !confirm(`Apagar o gasto de ${formatarReais(l.valorCentavos)} (${formatarData(l.data)})?`)) return;
    if (editandoId === id) editandoId = null;
    ctx.atualizar((e) => { e.lancamentos = e.lancamentos.filter((x) => x.id !== id); }, { aviso: 'Gasto apagado.' });
  },

  adicionarFixo(form, ev, ctx) {
    const f = form.elements;
    const valor = valorValido(f.valor.value, ctx);
    const dia = Number(f.dia.value);
    if (valor == null) return;
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) { ctx.avisar('Dia entre 1 e 31.', true); return; }
    ctx.atualizar((e) => {
      e.recorrencias.push({ id: novoId('r'), descricao: f.descricao.value.trim(), valorCentavos: valor, dia,
        inicio: `${mesDe(ctx.hoje)}-01`, fim: f.fim.value || null, categoriaId: f.categoria.value });
    }, { aviso: 'Gasto fixo adicionado.' });
  },

  removerFixo(el, ev, ctx) {
    const i = Number(el.dataset.indice);
    const r = ctx.estado.recorrencias[i];
    if (!confirm(`Remover “${r.descricao}”? Some de todos os meses.`)) return;
    ctx.atualizar((e) => { e.recorrencias.splice(i, 1); }, { aviso: 'Removido.' });
  },

  adicionarParcelado(form, ev, ctx) {
    const f = form.elements;
    const valor = valorValido(f.valor.value, ctx);
    const parcelas = Number(f.parcelas.value);
    if (valor == null) return;
    if (!Number.isInteger(parcelas) || parcelas < 2 || parcelas > 72) { ctx.avisar('Use de 2 a 72 parcelas.', true); return; }
    if (!ehDataISO(f.primeira.value)) { ctx.avisar('Data da 1ª parcela inválida.', true); return; }
    ctx.atualizar((e) => {
      e.parcelamentos.push({ id: novoId('p'), descricao: f.descricao.value.trim(), valorParcelaCentavos: valor,
        parcelas, primeiraData: f.primeira.value, categoriaId: f.categoria.value });
    }, { aviso: `${parcelas} parcelas de ${formatarReais(valor)} adicionadas.` });
  },

  removerParcelado(el, ev, ctx) {
    const i = Number(el.dataset.indice);
    const p = ctx.estado.parcelamentos[i];
    if (!confirm(`Remover “${p.descricao}” e todas as parcelas?`)) return;
    ctx.atualizar((e) => { e.parcelamentos.splice(i, 1); }, { aviso: 'Removido.' });
  },

  nomeCategoria(el, ev, ctx) {
    const nome = el.value.trim();
    if (!nome) { ctx.avisar('O nome não pode ficar vazio.', true); return; }
    ctx.atualizar((e) => { e.categorias[Number(el.dataset.indice)].nome = nome; }, { aviso: 'Salvo.' });
  },

  orcamentoCategoria(el, ev, ctx) {
    const texto = el.value.trim();
    const v = texto ? lerReais(texto) : null;
    if (texto && (v == null || v < 0)) { ctx.avisar('Orçamento inválido.', true); return; }
    ctx.atualizar((e) => { e.categorias[Number(el.dataset.indice)].orcamentoCentavos = v; }, { aviso: 'Salvo.' });
  },

  removerCategoria(el, ev, ctx) {
    const i = Number(el.dataset.indice);
    const c = ctx.estado.categorias[i];
    if (c.id === CATEGORIA_RESERVA) return;
    if (!confirm(`Remover a categoria “${c.nome}”? Os gastos dela passam para “Outros”.`)) return;
    ctx.atualizar((e) => {
      e.categorias.splice(i, 1);
      const mover = (x) => (x.categoriaId === c.id ? { ...x, categoriaId: CATEGORIA_RESERVA } : x);
      e.lancamentos = e.lancamentos.map(mover);
      e.recorrencias = e.recorrencias.map(mover);
      e.parcelamentos = e.parcelamentos.map(mover);
    }, { aviso: 'Categoria removida.' });
  },

  adicionarCategoria(form, ev, ctx) {
    const nome = form.elements.nome.value.trim();
    if (!nome) return;
    ctx.atualizar((e) => { e.categorias.push({ id: novoId('c'), nome, orcamentoCentavos: null }); }, { aviso: 'Categoria adicionada.' });
  },

  valorEstimativa(el, ev, ctx) {
    const texto = el.value.trim();
    const v = texto ? lerReais(texto) : null;
    if (texto && (v == null || v < 0)) { el.setAttribute('aria-invalid', 'true'); ctx.avisar('Valor inválido. Use, por exemplo, 350,00.', true); return; }
    ctx.atualizar((e) => { e.estimativas[Number(el.dataset.indice)].valorCentavos = v; }, { aviso: 'Salvo.' });
  },

  removerEstimativa(el, ev, ctx) {
    const i = Number(el.dataset.indice);
    const nome = ctx.estado.estimativas[i].nome;
    ctx.atualizar((e) => { e.estimativas.splice(i, 1); }, { aviso: `“${nome}” excluído.` });
  },

  adicionarEstimativa(form, ev, ctx) {
    const nome = form.elements.nome.value.trim();
    const texto = form.elements.valor.value.trim();
    const v = texto ? lerReais(texto) : null;
    if (!nome) return;
    if (texto && (v == null || v < 0)) { ctx.avisar('Valor inválido.', true); return; }
    const categoriaId = form.elements.categoria?.value || CATEGORIA_RESERVA;
    ctx.atualizar((e) => { e.estimativas.push({ id: novoId('e'), nome, categoriaId, valorCentavos: v }); },
      { aviso: `“${nome}” adicionado.` });
    document.getElementById('nova-estimativa')?.focus();
  },

  adicionarSugestao(el, ev, ctx) {
    const id = novoId('e');
    const { nome, categoria } = el.dataset;
    ctx.atualizar((e) => { e.estimativas.push({ id, nome, categoriaId: categoria, valorCentavos: null }); },
      { aviso: `“${nome}” adicionado. Coloque o valor.` });
    const campo = document.getElementById(`est-${id}`);
    campo?.scrollIntoView({ block: 'center' });
    campo?.focus();
  },

  restaurarEstimativas(el, ev, ctx) {
    ctx.atualizar((e) => {
      const faltando = estimativasPadrao().filter((p) => !e.estimativas.some((x) => x.id === p.id));
      e.estimativas.push(...faltando);
    }, { aviso: 'Itens de volta.' });
  },

  desfazerDas(el, ev, ctx) {
    const comp = el.dataset.competencia;
    ctx.atualizar((e) => { const p = { ...e.dasPagos }; delete p[comp]; e.dasPagos = p; },
      { aviso: `Pagamento do DAS ${comp.slice(5)}/${comp.slice(0, 4)} desfeito; o lembrete voltou ao Painel.` });
  },

  carregarExemplo: (el, ev, ctx) => ctx.carregarExemplo(),
  apagarExemplo: (el, ev, ctx) => ctx.apagarExemplo(),
};

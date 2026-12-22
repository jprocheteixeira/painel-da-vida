// Ponto de entrada: carrega os dados, cuida das rotas, dos eventos e do salvamento.

import { carregar, salvar, lerTema, salvarTema, lerOcultar, salvarOcultar } from '../storage/repositorio.js';
import { ocultarValores } from '../utils/dinheiro.js';
import { gerarBackup, lerArquivo, mesclarPacote, nomeArquivoBackup } from '../storage/backup.js';
import { estadoInicial } from '../storage/migracoes.js';
import { estadoDeExemplo } from '../storage/exemplo.js';
import { hojeISO } from '../utils/datas.js';
import { baixarArquivo, html, copiarTexto } from './util.js';
import { PERGUNTAS, responder, resumoParaClaude } from '../dominio/assistente.js';
import * as painel from './views/painel.js';
import * as inicio from './views/inicio.js';
import * as mes from './views/mes.js';
import { abrirLancamento } from './lancar.js';
import * as pj from './views/pj.js';
import * as caixa from './views/caixa.js';
import * as gastos from './views/gastos.js';
import * as ajustes from './views/ajustes.js';

const VIEWS = { inicio, mes, painel, pj, caixa, gastos, ajustes };
const main = document.getElementById('conteudo');
const toast = document.getElementById('aviso');

const inicial = carregar();
let estado = inicial.estado;

function lerRota() {
  const [nome = '', ...params] = location.hash.replace(/^#\/?/, '').split('/');
  return { nome: VIEWS[nome] ? nome : 'inicio', params };
}

const ctx = {
  get estado() { return estado; },
  get hoje() { return hojeISO(); },
  rota: lerRota(),

  /** Altera os dados: `fn` recebe uma cópia e pode mutá-la ou devolver outra. */
  atualizar(fn, { aviso, renderizar = true } = {}) {
    const copia = structuredClone(estado);
    const novo = fn(copia) || copia;
    estado = novo;
    if (!salvar(estado)) avisar('Não foi possível salvar neste navegador.', true);
    else if (aviso) avisar(aviso);
    if (renderizar) render();
  },

  substituirEstado(novo, aviso) {
    estado = novo;
    salvar(estado);
    render();
    if (aviso) avisar(aviso);
  },

  avisar,
  ir(hash) { location.hash = hash; },
  exportar,
};

let temporizadorAviso;
function avisar(texto, erro = false) {
  toast.textContent = texto;
  toast.classList.toggle('erro', erro);
  toast.classList.add('visivel');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => toast.classList.remove('visivel'), erro ? 5000 : 2600);
}

function exportar() {
  const agora = new Date().toISOString();
  baixarArquivo(nomeArquivoBackup(ctx.hoje), JSON.stringify(gerarBackup(estado, agora), null, 2));
  ctx.atualizar((e) => { e.meta.ultimoBackup = ctx.hoje; }, { aviso: 'Backup baixado.' });
}

let importacaoPendente = null;

export async function importarArquivo(arquivo) {
  try {
    importarTexto(await arquivo.text());
  } catch (erro) {
    avisar(erro.message, true);
  }
}

/** Importa um backup ou um pacote "mesclar" a partir do texto (arquivo, colado ou link): mostra a pergunta na tela. */
export function importarTexto(texto) {
  try {
    const lido = lerArquivo(texto);
    importacaoPendente = { texto, tipo: lido.tipo, descricao: lido.tipo === 'mesclar' ? lido.pacote.descricao || '' : '' };
  } catch (erro) {
    avisar(erro.message, true);
    return false;
  }
  render();
  window.scrollTo(0, 0);
  return true;
}
ctx.importarArquivo = importarArquivo;
ctx.abrirLancamento = (id) => abrirLancamento(ctx, id);
ctx.importarTexto = importarTexto;

ctx.carregarExemplo = () => {
  const temDados = Boolean(estado.contrato.inicio) || Object.keys(estado.marcas).length > 0;
  if (temDados && !estado.meta.exemplo
    && !confirm('Os dados de exemplo substituem os seus dados atuais. Continuar?')) return;
  ctx.substituirEstado(estadoDeExemplo(ctx.hoje), 'Dados de exemplo carregados.');
};
const rotuloComp = (comp) => `${comp.slice(5)}/${comp.slice(0, 4)}`;
ctx.marcarDasPago = (comp) => ctx.atualizar((e) => { e.dasPagos = { ...e.dasPagos, [comp]: ctx.hoje }; },
  { aviso: `DAS ${rotuloComp(comp)} marcado como pago.` });
ctx.marcarDasPedido = (comp) => ctx.atualizar((e) => {
  e.dasTerceiros = { ...e.dasTerceiros, [comp]: { ...e.dasTerceiros[comp], pedidoEm: ctx.hoje } };
}, { aviso: 'Anotado: dinheiro pedido.' });
ctx.apagarExemplo = () => ctx.substituirEstado(estadoInicial(), 'Dados de exemplo apagados.');
ctx.apagarTudo = () => ctx.substituirEstado(estadoInicial(), 'Todos os dados foram apagados.');

// ---------- tema ----------

const TEMAS = ['auto', 'claro', 'escuro'];
const NOME_TEMA = { auto: 'automático', claro: 'claro', escuro: 'escuro' };
function aplicarTema(tema) {
  if (tema === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = tema;
  document.getElementById('botao-tema')?.setAttribute('aria-label', `Tema: ${NOME_TEMA[tema]}. Trocar tema`);
}
aplicarTema(lerTema());

// ---------- olhinho: esconder os valores em reais (só na tela; textos copiados saem com os valores) ----------

let oculto = lerOcultar();
function aplicarOlho() {
  const b = document.getElementById('botao-olho');
  b?.setAttribute('aria-pressed', String(oculto));
  b?.setAttribute('aria-label', oculto ? 'Mostrar valores' : 'Esconder valores');
  b?.setAttribute('title', oculto ? 'Mostrar valores' : 'Esconder valores');
  document.documentElement.classList.toggle('valores-ocultos', oculto);
}
aplicarOlho();
const mascarar = (texto) => (oculto ? ocultarValores(texto) : texto);

// ---------- renderização ----------

function render() {
  ctx.rota = lerRota();
  const view = VIEWS[ctx.rota.nome];
  const foco = document.activeElement?.id;
  const rolagem = window.scrollY;
  const abertos = [...main.querySelectorAll('details[id][open]')].map((d) => d.id);
  main.innerHTML = mascarar(faixaImportacao() + view.render(ctx));
  for (const id of abertos) document.getElementById(id)?.setAttribute('open', '');
  document.title = `${view.titulo(ctx)} · Painel da Vida`;
  const aba = { caixa: 'inicio', painel: 'inicio' }[ctx.rota.nome] || ctx.rota.nome;
  for (const a of document.querySelectorAll('a[data-rota]')) {
    if (a.dataset.rota === aba) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  view.aoMontar?.(main, ctx);
  if (foco) document.getElementById(foco)?.focus({ preventScroll: true });
  window.scrollTo(0, rolagem);
}

function acaoDe(el, atributo) {
  const view = VIEWS[ctx.rota.nome];
  const nome = el.dataset[atributo];
  return view.acoes?.[nome];
}

// ---------- "?": perguntas prontas e "Perguntar ao Claude" ----------

const dialogoAjuda = document.getElementById('ajuda');

function renderAjuda(resposta) {
  dialogoAjuda.innerHTML = mascarar(html`
    <div class="ajuda-topo">
      <h2 id="ajuda-titulo">Tirar uma dúvida</h2>
      <button type="button" class="btn btn-icone btn-fantasma" data-acao="fecharAjuda" aria-label="Fechar">✕</button>
    </div>
    <div class="ajuda-perguntas">${html.cru(PERGUNTAS.map((p) => html`<button type="button" class="chip-pergunta"
      data-acao="perguntaAjuda" data-pergunta="${p.id}">${p.texto}</button>`))}</div>
    <div class="ajuda-resposta" aria-live="polite">${html.cru(resposta ? html`
      <h3>${resposta.titulo}</h3>
      <ul>${html.cru(resposta.linhas.map((l) => html`<li>${l}</li>`))}</ul>
      ${html.cru(resposta.ir ? html`<a class="btn btn-pequeno" href="${resposta.ir}" data-acao="fecharAjuda">Abrir no app</a>` : '')}`
      : '<p class="subtitulo">Toque numa pergunta: a resposta sai dos seus dados, aqui no aparelho.</p>')}</div>
    <form class="ajuda-claude" data-acao-form="perguntarClaude">
      <label class="campo"><span>Outra dúvida? Pergunte ao Claude</span>
        <textarea id="pergunta-claude" rows="2" placeholder="Ex.: como emito a minha primeira nota?"></textarea></label>
      <button type="submit" class="btn btn-primario">Copiar resumo e abrir o Claude</button>
      <small class="subtitulo">Copia um resumo dos seus prazos (sem CNPJ, e-mails nem nº da OC) com a sua pergunta.
        No Claude, é só colar e enviar.</small>
    </form>`);
}

async function perguntarClaude(form) {
  const pergunta = form.querySelector('textarea').value;
  // copia e abre no mesmo toque (o celular bloqueia abrir janela depois de esperar)
  const copia = copiarTexto(resumoParaClaude(estado, ctx.hoje, pergunta));
  window.open('https://claude.ai/new', '_blank', 'noopener');
  const ok = await copia;
  avisar(ok ? 'Resumo copiado. Cole no Claude e envie.' : 'Não foi possível copiar: tente de novo.', !ok);
}

dialogoAjuda.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-acao-form="perguntarClaude"]');
  if (!form) return;
  ev.preventDefault();
  ev.stopPropagation();
  perguntarClaude(form);
});
dialogoAjuda.addEventListener('click', (ev) => {
  if (ev.target === dialogoAjuda) dialogoAjuda.close(); // toque fora da janela
});

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-acao]');
  if (!el) return;
  const nome = el.dataset.acao;
  if (nome === 'abrirAjuda') { renderAjuda(null); dialogoAjuda.showModal(); return; }
  if (nome === 'fecharAjuda') { dialogoAjuda.close(); return; }
  if (nome === 'perguntaAjuda') {
    renderAjuda(responder(el.dataset.pergunta, estado, ctx.hoje));
    dialogoAjuda.querySelector(`[data-pergunta="${el.dataset.pergunta}"]`)?.focus();
    return;
  }
  if (nome === 'exportar') { exportar(); return; }
  if (nome === 'novoLancamento') { abrirLancamento(ctx); return; }
  if (nome === 'olho') {
    oculto = !oculto;
    salvarOcultar(oculto);
    aplicarOlho();
    render();
    avisar(oculto ? 'Valores escondidos' : 'Valores à mostra');
    return;
  }
  if (nome === 'tema') {
    const atual = lerTema();
    const prox = TEMAS[(TEMAS.indexOf(atual) + 1) % TEMAS.length];
    salvarTema(prox);
    aplicarTema(prox);
    render();
    avisar(`Tema ${NOME_TEMA[prox]}`);
    return;
  }
  if (nome === 'importarPendente') { confirmarImportacaoPendente(); return; }
  if (nome === 'cancelarPendente') { importacaoPendente = null; render(); avisar('Importação cancelada.'); return; }
  const fn = acaoDe(el, 'acao');
  if (fn) { ev.preventDefault(); fn(el, ev, ctx); }
});

document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-ao-mudar]');
  const fn = el && acaoDe(el, 'aoMudar');
  if (fn) fn(el, ev, ctx);
});

document.addEventListener('input', (ev) => {
  const el = ev.target.closest('[data-ao-digitar]');
  const fn = el && acaoDe(el, 'aoDigitar');
  if (fn) fn(el, ev, ctx);
});

document.addEventListener('submit', (ev) => {
  const el = ev.target.closest('form[data-ao-enviar]');
  if (!el) return;
  ev.preventDefault();
  const fn = acaoDe(el, 'aoEnviar');
  if (fn) fn(el, ev, ctx);
});

// link de importação: #importar=<JSON em base64url>. O que vem depois de # não vai para o servidor.
function textoDoLinkDeImportacao() {
  const m = location.hash.match(/^#importar=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  history.replaceState(null, '', `${location.pathname}${location.search}#/caixa`);
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    avisar('O link de importação está incompleto. Copie o link inteiro.', true);
    return null;
  }
}
// Pergunta na própria tela (faixa com botões), não com confirm(): navegadores de dentro de apps
// (WhatsApp, Claude) e alguns celulares escondem o confirm() e a importação não acontecia.
function importarDoLink() {
  const texto = textoDoLinkDeImportacao();
  if (texto == null) return false;
  if (!importarTexto(texto)) render();
  return true;
}
function faixaImportacao() {
  if (!importacaoPendente) return '';
  const { tipo, descricao } = importacaoPendente;
  return html`<div class="faixa faixa-info faixa-importar" role="alert">
    <div><strong>${tipo === 'mesclar' ? 'Importar estes lançamentos?' : 'Importar este backup?'}</strong>
      ${tipo === 'mesclar'
        ? 'Acrescenta lançamentos e ajustes aos seus dados (não apaga contrato, OC nem dias marcados).'
        : 'Atenção: substitui TODOS os dados deste aparelho.'}
      ${descricao ? html.cru(html`<small>${descricao}</small>`) : ''}
      <div class="linha-acoes"><button type="button" class="btn btn-primario" data-acao="importarPendente">Importar</button>
        <button type="button" class="btn" data-acao="cancelarPendente">Cancelar</button></div></div>
  </div>`;
}
function confirmarImportacaoPendente() {
  const p = importacaoPendente;
  importacaoPendente = null;
  if (!p) return;
  try {
    const lido = lerArquivo(p.texto);
    if (lido.tipo === 'mesclar') ctx.substituirEstado(mesclarPacote(estado, lido.pacote), 'Lançamentos importados.');
    else ctx.substituirEstado(lido.estado, 'Backup importado.');
  } catch (erro) {
    avisar(erro.message, true);
    render();
  }
}

window.addEventListener('hashchange', () => {
  document.getElementById('lancar')?.close();
  if (importarDoLink()) return;
  const antes = ctx.rota.nome;
  render();
  if (lerRota().nome !== antes) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
});

// os campos salvam no "change" (ao sair do campo): se o app for fechado ou trocado com um campo
// ainda em edição, tira o foco para disparar o salvamento
function salvarCampoEmEdicao() {
  const el = document.activeElement;
  if (el?.matches?.('input, textarea, select')) el.blur();
}
window.addEventListener('pagehide', salvarCampoEmEdicao);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') salvarCampoEmEdicao();
});

// atualiza "hoje" se o app ficar aberto de um dia para o outro
let diaRenderizado = ctx.hoje;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ctx.hoje !== diaRenderizado) {
    diaRenderizado = ctx.hoje;
    render();
  }
});

// ---------- dicas dos gráficos (mouse e toque) ----------

const dica = document.createElement('div');
dica.className = 'dica';
dica.setAttribute('role', 'tooltip');
document.body.append(dica);
function mostrarDica(alvo, x, y) {
  dica.textContent = alvo.dataset.dica;
  dica.classList.add('visivel');
  const r = dica.getBoundingClientRect();
  const left = Math.min(Math.max(8, x - r.width / 2), window.innerWidth - r.width - 8);
  dica.style.left = `${left}px`;
  dica.style.top = `${Math.max(8, y - r.height - 12)}px`;
}
document.addEventListener('pointermove', (ev) => {
  const alvo = ev.target.closest?.('[data-dica]');
  if (alvo) mostrarDica(alvo, ev.clientX, ev.clientY);
  else dica.classList.remove('visivel');
});
document.addEventListener('scroll', () => dica.classList.remove('visivel'), { passive: true });

// atalho: tecla N abre o lançamento de gasto (fora de campos de texto)
document.addEventListener('keydown', (ev) => {
  if (ev.key.toLowerCase() !== 'n' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (document.querySelector('dialog[open]')) return;
  ev.preventDefault();
  abrirLancamento(ctx);
});

// os gráficos mudam de largura lógica no celular: redesenha ao cruzar o limite
let telaEstreita = window.innerWidth < 600;
let esperaRedesenho;
window.addEventListener('resize', () => {
  if ((window.innerWidth < 600) !== telaEstreita) { telaEstreita = !telaEstreita; render(); return; }
  // o gráfico do Início acompanha a largura da tela
  if (ctx.rota.nome === 'inicio') { clearTimeout(esperaRedesenho); esperaRedesenho = setTimeout(render, 250); }
});

// pede ao navegador para não apagar os dados sozinho quando faltar espaço
navigator.storage?.persist?.().catch(() => {});

// app instalável e com abertura sem internet (não mexe nos dados, que ficam no localStorage)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* segue funcionando sem ele */ });
}

window.__painelIniciado = true;
if (!importarDoLink()) render();
if (inicial.aviso) avisar(inicial.aviso, true);

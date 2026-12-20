// Backup em JSON: exportar, importar e lembrete mensal (último dia útil do mês).

import { mesDe, somarMeses, somarDias } from '../utils/datas.js';
import { ultimoDiaUtil } from '../dominio/calendario.js';
import { migrar, VERSAO_ATUAL } from './migracoes.js';

export const APP = 'painel-da-vida';

export function gerarBackup(estado, agoraISO) {
  return { app: APP, versao: VERSAO_ATUAL, exportadoEm: agoraISO, dados: estado };
}

/** Lê o texto de um backup (ou dos dados puros) e devolve o estado migrado. */
export function lerBackup(texto) {
  let json;
  try {
    json = JSON.parse(texto);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (json && json.app && json.app !== APP) throw new Error('Este arquivo não é um backup do Painel da Vida.');
  const dados = json && json.app === APP ? json.dados : json;
  return migrar(dados);
}

// ---------- pacote para mesclar ----------
// Arquivo { app, tipo: 'mesclar', descricao?, dados: {...}, remover?: {...} } que ACRESCENTA ao que já existe
// no aparelho, sem trocar o resto (contrato, OC, marcas…). Serve para lançar vários itens de uma vez.
// - listas com id (lancamentos, parcelamentos, recorrencias, categorias, pessoas, contas): troca o item de
//   mesmo id ou acrescenta (importar de novo não duplica);
// - objetos (caixa, cartao, mei, dasPagos, dasValores, dasTerceiros, medicoes): mescla campo a campo
//   (medicoes: por mês, com o histórico mesclado);
// - remover: { chave: [ids ou chaves] } apaga itens/chaves (ex.: { dasTerceiros: ['2026-10'] }).

const LISTAS_COM_ID = ['lancamentos', 'parcelamentos', 'recorrencias', 'categorias', 'pessoas', 'contas'];
const OBJETOS = ['caixa', 'cartao', 'mei', 'dasPagos', 'dasValores', 'dasTerceiros'];

export function ehPacoteMesclar(json) {
  return Boolean(json && json.app === APP && json.tipo === 'mesclar' && json.dados && typeof json.dados === 'object');
}

/** Aplica um pacote 'mesclar' sobre o estado (devolve um estado novo, já migrado). */
export function mesclarPacote(estado, pacote) {
  const d = structuredClone(estado);
  const p = pacote.dados;
  for (const chave of LISTAS_COM_ID) {
    if (!Array.isArray(p[chave])) continue;
    const lista = [...(d[chave] || [])];
    for (const item of p[chave]) {
      const i = lista.findIndex((x) => x.id === item.id);
      if (i >= 0) lista[i] = { ...lista[i], ...item }; else lista.push(item);
    }
    d[chave] = lista;
  }
  for (const chave of OBJETOS) {
    if (p[chave] && typeof p[chave] === 'object') d[chave] = { ...(d[chave] || {}), ...p[chave] };
  }
  if (p.medicoes && typeof p.medicoes === 'object') {
    const med = { ...(d.medicoes || {}) };
    for (const [mes, m] of Object.entries(p.medicoes)) {
      const atual = med[mes] || { mes, estado: 'trabalhando', historico: {}, resumo: '', numeroNF: '' };
      med[mes] = { ...atual, ...m, historico: { ...(atual.historico || {}), ...(m.historico || {}) } };
    }
    d.medicoes = med;
  }
  for (const [chave, ids] of Object.entries(pacote.remover || {})) {
    if (!Array.isArray(ids)) continue;
    if (Array.isArray(d[chave])) d[chave] = d[chave].filter((x) => !ids.includes(x.id));
    else if (d[chave] && typeof d[chave] === 'object') {
      d[chave] = { ...d[chave] };
      for (const k of ids) delete d[chave][k];
    }
  }
  return migrar(d);
}

/** Lê um arquivo e diz se é backup completo ou pacote para mesclar. */
export function lerArquivo(texto) {
  let json;
  try {
    json = JSON.parse(texto);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (ehPacoteMesclar(json)) return { tipo: 'mesclar', pacote: json };
  return { tipo: 'backup', estado: lerBackup(texto) };
}

export function nomeArquivoBackup(hoje) {
  return `painel-da-vida-backup-${hoje}.json`;
}

/**
 * Backup mensal no ÚLTIMO DIA ÚTIL do mês (o mesmo dia de enviar o boletim, para virar um hábito só).
 * Devolve a data do próximo backup devido: o do mês passado, se ficou para trás; senão o deste mês;
 * se o deste mês já foi feito, o do mês que vem. null quando não há dados para guardar.
 */
export function proximoBackup(estado, hoje) {
  const temDados = Object.keys(estado.marcas).length > 0 || Boolean(estado.contrato.inicio);
  if (!temDados || estado.meta.exemplo) return null;
  // referência: o último backup; se nunca houve, a véspera do primeiro dado (contrato ou dia marcado)
  const inicio = [estado.contrato.inicio, ...Object.keys(estado.marcas)].filter(Boolean).sort()[0];
  const base = estado.meta.ultimoBackup || somarDias(inicio, -1);
  const mes = mesDe(hoje);
  const anterior = ultimoDiaUtil(somarMeses(mes, -1), estado.feriados);
  const desteMes = ultimoDiaUtil(mes, estado.feriados);
  if (base < anterior) return anterior;
  if (base < desteMes) return desteMes;
  return ultimoDiaUtil(somarMeses(mes, 1), estado.feriados);
}

/** true se o backup do mês já venceu (aparece a faixa de lembrete no Painel). */
export function precisaLembreteBackup(estado, hoje) {
  const data = proximoBackup(estado, hoje);
  return Boolean(data) && data <= hoje;
}

/** Datas de backup (último dia útil de cada mês) de hoje até `ateMes`, para pôr na agenda. */
export function datasBackup(estado, hoje, ateMes) {
  const primeira = proximoBackup(estado, hoje);
  if (!primeira) return [];
  const datas = [];
  for (let m = mesDe(primeira); m <= ateMes; m = somarMeses(m, 1)) {
    const d = ultimoDiaUtil(m, estado.feriados);
    if (d >= hoje) datas.push(d);
  }
  return datas;
}

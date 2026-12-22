// Emojis das categorias e dos tipos de movimento (do sistema: sem fonte externa).

const POR_CATEGORIA = {
  carro: '🚗', viagem: '✈️', combustivel: '⛽', alimentacao: '🍽️', familia: '🏠', impostos: '🧾',
  estudos: '📚', outros: '🏷️',
};
const POR_ORIGEM = {
  recebimento: '💼', das: '🧾', cartao: '💳', pessoa: '🤝', parcela: '📄', fixo: '🔁', previsto: '≈',
};

/** Emoji de uma categoria (pelo id; as criadas pelo usuário usam a etiqueta). */
export function emojiCategoria(id) {
  return POR_CATEGORIA[id] || '🏷️';
}

/** Emoji de um movimento de caixa (fluxos): gasto pela categoria, o resto pela origem. */
export function emojiMovimento(m) {
  if (m.origem === 'gasto') return emojiCategoria(m.categoriaId);
  if (m.valorCentavos > 0) return POR_ORIGEM.recebimento;
  return POR_ORIGEM[m.origem] || '•';
}

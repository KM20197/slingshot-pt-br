'use strict';
// C3/D-2: preserva o reescalonamento de valores de apresentação dos financiadores
// quando o texto passa de £NNk para R$ NN mil. Não altera cash, equity, bônus,
// elegibilidade, ordem de arrays, IDs, seletores ou saves.
const OLD_ANGEL = "? f.desc.replace(/£(\\d+(?:\\.\\d+)?)k\\b/g, (_, n) => parseFloat(n) === 350 ? '£350k' : `£${Math.round(parseFloat(n) * cheque)}k`)";
const NEW_ANGEL = "? f.desc.replace(/R\\$\\s?(\\d+(?:\\.\\d+)?)\\s?mil\\b/g, (_, n) => parseFloat(n) === 350 ? 'R$ 350 mil' : `R$ ${Math.round(parseFloat(n) * cheque)} mil`)";
const OLD_PACK = "? f.desc.replace(/£(\\d+(?:\\.\\d+)?)k\\b/g, (_, n) => `£${Math.round(parseFloat(n) * pack)}k`)";
const NEW_PACK = "? f.desc.replace(/R\\$\\s?(\\d+(?:\\.\\d+)?)\\s?mil\\b/g, (_, n) => `R$ ${Math.round(parseFloat(n) * pack)} mil`)";

function once(text, before, after, label) {
  const first = text.indexOf(before);
  if (first < 0) throw Error('Âncora de moeda do financiador ausente: ' + label);
  if (text.indexOf(before, first + before.length) >= 0) throw Error('Âncora de moeda do financiador ambígua: ' + label);
  return text.slice(0, first) + after + text.slice(first + before.length);
}

function apply(html) {
  let out = html;
  out = once(out, OLD_ANGEL, NEW_ANGEL, 'angel');
  out = once(out, OLD_PACK, NEW_PACK, 'pack');
  if (out.includes(OLD_ANGEL) || out.includes(OLD_PACK)) throw Error('Âncora de moeda do financiador permaneceu');
  const method = out.slice(out.indexOf('modeFunder(f) {'), out.indexOf('modeBase(stage) {'));
  if (!method.includes('R$ ${Math.round(parseFloat(n) * cheque)} mil') || !method.includes('R$ ${Math.round(parseFloat(n) * pack)} mil')) {
    throw Error('Reescalonamento em R$ não foi aplicado ao modeFunder');
  }
  if (/£\d/.test(method)) throw Error('Resíduo de £ no reescalonamento do modeFunder');
  return {
    html: out,
    report: {
      method: 'Game.modeFunder',
      pairs: 2,
      currency: 'R$ ... mil',
      preserved: ['cash', 'equity', 'stage', 'bônus', 'elegibilidade', 'ordem', 'IDs', 'seletores', 'saves'],
    },
  };
}

module.exports = { apply };

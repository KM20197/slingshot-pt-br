'use strict';
const catalogue = require('../locales/c5-help-game.pt-BR.json');

const banned = /NHS|NICE|MHRA|FCA|FTSE 100|Innovate UK|UKRI|British Business Bank|Dragons' Den|£/;
const allowedClassification = new Set([
  'token_institucional_neutralizado',
  'token_institucional_e_moeda',
  'token_institucional_e_bandeira',
  'token_institucional_svg',
  'token_institucional_html',
  'programa_ficticio'
]);

function apply(html) {
  if (!html || typeof html !== 'string') throw new Error('C5: HTML ausente.');
  if (catalogue.version !== 1 || !Array.isArray(catalogue.entries) || !catalogue.entries.length) {
    throw new Error('C5: catálogo inválido.');
  }
  const applied = [];
  const seenPaths = new Set();
  for (const entry of catalogue.entries) {
    if (!Array.isArray(entry.paths) || !entry.paths.length) throw new Error('C5: entrada sem caminho.');
    if (!allowedClassification.has(entry.classification)) throw new Error('C5: classificação inválida: ' + entry.classification);
    if (!Array.isArray(entry.replacements) || !entry.replacements.length) throw new Error('C5: entrada sem substituições: ' + entry.paths[0]);
    for (const path of entry.paths) seenPaths.add(path);
    for (const replacement of entry.replacements) {
      const { source, target, count } = replacement;
      if (typeof source !== 'string' || !source || typeof target !== 'string' || !target) {
        throw new Error('C5: par inválido em ' + entry.paths[0]);
      }
      if (!Number.isInteger(count) || count < 1) throw new Error('C5: contagem inválida em ' + entry.paths[0]);
      if (banned.test(target)) throw new Error('C5: alvo ainda contém token: ' + target);
      let occurrences = 0;
      let index = -1;
      while ((index = html.indexOf(source, index + 1)) >= 0) occurrences += 1;
      if (occurrences !== count) {
        throw new Error('C5: âncora ' + JSON.stringify(source.slice(0, 70)) + ' ocorre ' + occurrences + ' vez(es), esperado ' + count + '.');
      }
      const at = html.indexOf(source);
      html = html.slice(0, at) + target + html.slice(at + source.length);
      applied.push({ path: entry.paths[0], source, target });
    }
  }
  for (const item of catalogue.preNeutralized) {
    for (const path of item.paths) seenPaths.add(path);
  }
  return {
    html,
    report: {
      entries: catalogue.entries.length,
      replacements: applied.length,
      paths: seenPaths.size,
      preNeutralized: catalogue.preNeutralized.length
    }
  };
}

module.exports = { apply, catalogue };

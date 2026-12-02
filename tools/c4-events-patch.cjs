'use strict';
const acorn = require('acorn');
const walk = require('acorn-walk');
const catalogue = require('../locales/c4-events.pt-BR.json');

const ROOTS = ['NEWS', 'SHOCKS', 'REVENUE_MARKETING_EVENTS'];
const GROUPS = { NEWS: 5, SHOCKS: 7, REVENUE_MARKETING_EVENTS: 13 };
const banned = /\bNHS\b|\bNICE\b|\bMHRA\b|\bFCA\b|\bUKRI\b|\bHMRC\b|\bEIS\b|\bICO\b|\bUK\b|\bPM\b|\bBritish\b|FTSE 100|Innovate UK|British Business Bank|Dragons' Den|Bank of England|Banco da Inglaterra|Prime Minister|Information Commissioner|Reino Unido|britânico|£/;
const allowedClassification = new Set([
  'token_institucional_neutralizado',
  'token_institucional_e_moeda',
  'residuo_semantico_neutralizado',
  'endosso_politico_neutralizado',
  'coerencia_de_choque'
]);

function locate(html) {
  const found = {};
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=|application\/ld\+json/i.test(match[1])) continue;
    walk.simple(acorn.parse(match[2], { ecmaVersion: 'latest' }), {
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || !ROOTS.includes(node.id.name)) return;
        if (found[node.id.name]) throw new Error('C4: variável duplicada: ' + node.id.name);
        found[node.id.name] = node.init;
      }
    });
  }
  for (const name of ROOTS) if (!found[name]) throw new Error('C4: variável ausente: ' + name);
  return found;
}

function resolvePath(node, path) {
  for (const segment of path.split('.')) {
    if (/^\[\d+\]$/.test(segment)) {
      if (node.type !== 'ArrayExpression') throw new Error('C4: caminho não aponta para array: ' + path);
      node = node.elements[Number(segment.slice(1, -1))];
    } else {
      if (node.type !== 'ObjectExpression') throw new Error('C4: caminho não aponta para objeto: ' + path);
      const property = node.properties.find(item => item.type === 'Property' && !item.computed && (item.key.name ?? item.key.value) === segment);
      if (!property) throw new Error('C4: propriedade ausente em ' + path + ': ' + segment);
      node = property.value;
    }
    if (!node) throw new Error('C4: caminho interrompido: ' + path);
  }
  return node;
}

function readString(node, path) {
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  throw new Error('C4: valor não literal em ' + path);
}

function countOccurrences(text, needle) {
  let count = 0;
  let index = -1;
  while ((index = text.indexOf(needle, index + 1)) >= 0) count += 1;
  return count;
}

function validateCatalogue() {
  if (catalogue.version !== 1 || catalogue.scope !== 'C4') throw new Error('C4: catálogo divergente.');
  if (!Array.isArray(catalogue.entries) || catalogue.entries.length !== 25) throw new Error('C4: catálogo deve ter 25 caminhos.');
  const groups = { NEWS: 0, SHOCKS: 0, REVENUE_MARKETING_EVENTS: 0 };
  const paths = new Set();
  const sources = new Set();
  for (const entry of catalogue.entries) {
    if (!Array.isArray(entry.paths) || entry.paths.length !== 1) throw new Error('C4: cada entrada deve ter um caminho.');
    const path = entry.paths[0];
    const [root, leaf] = path.split('|');
    if (!ROOTS.includes(root) || !leaf) throw new Error('C4: caminho inválido: ' + path);
    if (root !== entry.group) throw new Error('C4: grupo divergente: ' + path);
    if (paths.has(path)) throw new Error('C4: caminho repetido: ' + path);
    paths.add(path);
    groups[root] += 1;
    if (!allowedClassification.has(entry.classification)) throw new Error('C4: classificação inválida: ' + entry.classification);
    if (typeof entry.consumer !== 'string' || !entry.consumer.trim()) throw new Error('C4: consumidor ausente: ' + path);
    if (typeof entry.justification !== 'string' || !entry.justification.trim()) throw new Error('C4: justificativa ausente: ' + path);
    if (!Array.isArray(entry.replacements) || entry.replacements.length !== 1) throw new Error('C4: cada caminho deve ter uma substituição.');
    for (const replacement of entry.replacements) {
      const { source, target, value, count } = replacement;
      if (typeof source !== 'string' || !source || typeof target !== 'string' || !target || typeof value !== 'string' || !value) {
        throw new Error('C4: par inválido: ' + path);
      }
      if (!Number.isInteger(count) || count !== 1) throw new Error('C4: contagem inválida: ' + path);
      if (source === target) throw new Error('C4: substituição sem efeito: ' + path);
      if (!target.includes(value)) throw new Error('C4: alvo não contém o valor do caminho: ' + path);
      if (banned.test(target)) throw new Error('C4: alvo ainda contém token: ' + target);
      if (sources.has(source)) throw new Error('C4: âncora repetida: ' + source);
      sources.add(source);
    }
  }
  for (const root of ROOTS) {
    if (groups[root] !== GROUPS[root]) throw new Error('C4: cobertura divergente em ' + root + ': ' + groups[root]);
  }
  if (paths.size !== 25) throw new Error('C4: cobertura de caminhos divergente.');
  return { groups, paths };
}

function apply(html) {
  if (!html || typeof html !== 'string') throw new Error('C4: HTML ausente.');
  const { groups } = validateCatalogue();
  if (!html.includes('const NEWS = {')) throw new Error('C4: NEWS ausente.');

  const before = locate(html);
  for (const entry of catalogue.entries) {
    const [root, path] = entry.paths[0].split('|');
    const replacement = entry.replacements[0];
    const current = readString(resolvePath(before[root], path), entry.paths[0]);
    if (!replacement.source.includes(current)) {
      throw new Error('C4: âncora não corresponde ao caminho ' + entry.paths[0] + ': ' + JSON.stringify(current.slice(0, 80)));
    }
    if (replacement.value !== replacement.target && current === replacement.value) {
      throw new Error('C4: caminho já substituído: ' + entry.paths[0]);
    }
  }

  let output = html;
  const applied = [];
  for (const entry of catalogue.entries) {
    const replacement = entry.replacements[0];
    const occurrences = countOccurrences(output, replacement.source);
    if (occurrences !== replacement.count) {
      throw new Error('C4: âncora ' + JSON.stringify(replacement.source.slice(0, 80)) + ' ocorre ' + occurrences + ' vez(es), esperado ' + replacement.count + '.');
    }
    for (let index = 0; index < replacement.count; index += 1) {
      const at = output.indexOf(replacement.source);
      output = output.slice(0, at) + replacement.target + output.slice(at + replacement.source.length);
    }
    if (output.includes(replacement.source)) throw new Error('C4: âncora permaneceu: ' + entry.paths[0]);
    applied.push({ path: entry.paths[0], source: replacement.source, target: replacement.target });
  }

  const after = locate(output);
  for (const entry of catalogue.entries) {
    const [root, path] = entry.paths[0].split('|');
    const replacement = entry.replacements[0];
    const current = readString(resolvePath(after[root], path), entry.paths[0]);
    if (current !== replacement.value) {
      throw new Error('C4: caminho não recebeu o alvo ' + entry.paths[0] + ': ' + JSON.stringify(current.slice(0, 80)));
    }
    if (banned.test(current)) throw new Error('C4: token remanescente em ' + entry.paths[0]);
  }

  return {
    html: output,
    report: {
      entries: catalogue.entries.length,
      replacements: applied.length,
      paths: applied.length,
      groups,
      source: catalogue.source,
      generated: catalogue.generated
    }
  };
}

module.exports = { apply, catalogue, locate, resolvePath, readString };

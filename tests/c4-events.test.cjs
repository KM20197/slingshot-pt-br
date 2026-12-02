'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const acorn = require('acorn');
const walk = require('acorn-walk');
const newsPatch = require('../tools/news-context-patch.cjs');
const c4Patch = require('../tools/c4-events-patch.cjs');

const fixture = JSON.parse(fs.readFileSync('tests/fixtures/c4-events-paths.json', 'utf8'));
const catalogue = JSON.parse(fs.readFileSync('locales/c4-events.pt-BR.json', 'utf8'));
const html = fs.readFileSync('index.html', 'utf8');
const source = fs.readFileSync('source/index.original.html', 'utf8');
const roots = ['NEWS', 'SHOCKS', 'REVENUE_MARKETING_EVENTS'];
const banned = /\bNHS\b|\bNICE\b|\bMHRA\b|\bFCA\b|\bUKRI\b|\bHMRC\b|\bEIS\b|\bICO\b|\bUK\b|\bPM\b|\bBritish\b|FTSE 100|Innovate UK|British Business Bank|Dragons' Den|Bank of England|Banco da Inglaterra|Prime Minister|Information Commissioner|Reino Unido|britânico|£/;

function locateAll(markup) {
  const found = {};
  for (const match of markup.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=|application\/ld\+json/i.test(match[1])) continue;
    walk.simple(acorn.parse(match[2], { ecmaVersion: 'latest' }), {
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || !roots.includes(node.id.name)) return;
        if (found[node.id.name]) throw new Error('variável duplicada: ' + node.id.name);
        found[node.id.name] = node.init;
      }
    });
  }
  for (const root of roots) assert.ok(found[root], root + ' ausente');
  return found;
}

function readValue(node) {
  if (node.type === 'Literal') return node.value;
  if (node.type === 'UnaryExpression' && node.argument.type === 'Literal' && typeof node.argument.value === 'number') {
    if (node.operator === '-') return -node.argument.value;
    if (node.operator === '+') return node.argument.value;
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  if (node.type === 'ArrayExpression') return node.elements.map(readValue);
  if (node.type === 'ObjectExpression') {
    const result = {};
    for (const property of node.properties) {
      assert.equal(property.type, 'Property');
      assert.equal(property.computed, false);
      result[property.key.name ?? property.key.value] = readValue(property.value);
    }
    return result;
  }
  throw new Error('valor não literal: ' + node.type);
}

function resolve(node, path) {
  for (const segment of path.split('.')) {
    if (/^\[\d+\]$/.test(segment)) {
      assert.equal(node.type, 'ArrayExpression', path);
      node = node.elements[Number(segment.slice(1, -1))];
    } else {
      assert.equal(node.type, 'ObjectExpression', path);
      const property = node.properties.find(item => item.type === 'Property' && !item.computed && (item.key.name ?? item.key.value) === segment);
      assert.ok(property, path + ': ' + segment);
      node = property.value;
    }
  }
  return node;
}

function readString(node, path) {
  const value = resolve(node, path);
  assert.equal(value.type, 'Literal', path);
  assert.equal(typeof value.value, 'string', path);
  return value.value;
}

function diff(before, after, prefix, changes) {
  if (Array.isArray(before)) {
    assert.ok(Array.isArray(after), prefix);
    assert.equal(before.length, after.length, prefix);
    before.forEach((value, index) => diff(value, after[index], prefix ? prefix + '.[' + index + ']' : '[' + index + ']', changes));
    return;
  }
  if (before && typeof before === 'object') {
    assert.ok(after && typeof after === 'object', prefix);
    assert.deepEqual(Object.keys(before), Object.keys(after), prefix);
    for (const key of Object.keys(before)) diff(before[key], after[key], prefix ? prefix + '.' + key : key, changes);
    return;
  }
  if (before !== after) changes.push({ path: prefix, before, after });
}

function expectedPaths(root) {
  return new Set(fixture.rows.filter(row => row.root === root).map(row => row.root + '|' + row.path));
}

function changedPaths(root, changes) {
  return new Set(changes.map(change => root + '|' + change.path));
}

function digits(value) {
  return String(value).match(/\d+/g) || [];
}

test('C4 mantém exatamente 25 caminhos, 5 de NEWS, 7 de SHOCKS e 13 de REVENUE_MARKETING_EVENTS', () => {
  assert.equal(fixture.total, 25);
  assert.equal(fixture.rows.length, 25);
  assert.equal(fixture.uniquePaths, 25);
  assert.deepEqual(fixture.groups, { NEWS: 5, SHOCKS: 7, REVENUE_MARKETING_EVENTS: 13 });
  assert.equal(catalogue.version, 1);
  assert.equal(catalogue.scope, 'C4');
  assert.equal(catalogue.entries.length, 25);
  const counts = { NEWS: 0, SHOCKS: 0, REVENUE_MARKETING_EVENTS: 0 };
  for (const [index, row] of fixture.rows.entries()) {
    const entry = catalogue.entries[row.catalogueEntry];
    assert.ok(entry, row.path);
    assert.equal(row.catalogueEntry, index);
    assert.equal(entry.group, row.root);
    assert.deepEqual(entry.paths, [row.root + '|' + row.path]);
    assert.equal(entry.classification, row.classification);
    assert.equal(entry.replacements.length, 1);
    assert.ok(entry.consumer.trim(), row.path);
    assert.ok(entry.justification.trim(), row.path);
    for (const token of row.tokens) assert.ok(entry.replacements[0].source.includes(token), row.path + ': ' + token);
    counts[row.root] += 1;
  }
  assert.deepEqual(counts, fixture.groups);
});

test('C4 remove os tokens dos alvos e mantém a fonte de cada par fora da saída final', () => {
  let replacements = 0;
  for (const entry of catalogue.entries) {
    const replacement = entry.replacements[0];
    replacements += 1;
    assert.notEqual(replacement.source, replacement.target, entry.paths[0]);
    assert.ok(replacement.target.includes(replacement.value), entry.paths[0]);
    assert.doesNotMatch(replacement.target, banned, entry.paths[0]);
    assert.doesNotMatch(replacement.value, banned, entry.paths[0]);
    assert.ok(html.includes(replacement.target), entry.paths[0] + ': alvo ausente');
    assert.ok(!html.includes(replacement.source), entry.paths[0] + ': fonte remanescente');
  }
  assert.equal(replacements, 25);
});

test('C4 entrega os 25 caminhos no gerado sem token, com o valor declarado no catálogo', () => {
  const generated = locateAll(html);
  for (const row of fixture.rows) {
    const entry = catalogue.entries[row.catalogueEntry];
    const value = readString(generated[row.root], row.path);
    assert.equal(value, entry.replacements[0].value, row.root + '|' + row.path);
    assert.doesNotMatch(value, banned, row.root + '|' + row.path);
    assert.equal(value, entry.replacements[0].value, row.root + '|' + row.path);
  }
});

test('C4 restringe o adendo de NEWS a 5 caminhos e preserva as outras 136 entradas', () => {
  const intermediate = newsPatch.apply(source).html;
  const after = c4Patch.apply(intermediate).html;
  const beforeNews = readValue(locateAll(intermediate).NEWS);
  const afterNews = readValue(locateAll(after).NEWS);
  const changes = [];
  diff(beforeNews, afterNews, '', changes);
  assert.deepEqual(changedPaths('NEWS', changes), expectedPaths('NEWS'));
  assert.equal(changes.length, 5);
  for (const change of changes) {
    assert.equal(typeof change.before, 'string', change.path);
    assert.equal(typeof change.after, 'string', change.path);
    assert.equal((change.after.match(/•/g) || []).length, 1, change.path);
    assert.deepEqual(digits(change.after), digits(change.before), change.path);
  }
  assert.equal(Object.values(beforeNews).flat().length, 141);
  assert.equal(Object.values(afterNews).flat().length, 141);
});

test('C4 restringe SHOCKS a 7 caminhos e REVENUE_MARKETING_EVENTS a 13, sem alterar efeitos, custos, AP ou ordem', () => {
  const intermediate = newsPatch.apply(source).html;
  const after = c4Patch.apply(intermediate).html;
  const beforeRoots = locateAll(intermediate);
  const afterRoots = locateAll(after);
  for (const root of ['SHOCKS', 'REVENUE_MARKETING_EVENTS']) {
    const changes = [];
    diff(readValue(beforeRoots[root]), readValue(afterRoots[root]), '', changes);
    assert.deepEqual(changedPaths(root, changes), expectedPaths(root));
    for (const change of changes) {
      assert.equal(typeof change.before, 'string', change.path);
      assert.equal(typeof change.after, 'string', change.path);
      assert.deepEqual(digits(change.after), digits(change.before), change.path);
    }
  }
  const beforeShocks = readValue(beforeRoots.SHOCKS);
  const afterShocks = readValue(afterRoots.SHOCKS);
  assert.deepEqual(afterShocks.economic.map(item => item.id), beforeShocks.economic.map(item => item.id));
  assert.deepEqual(afterShocks.regulatory.map(item => item.id), beforeShocks.regulatory.map(item => item.id));
  const beforeRevenue = readValue(beforeRoots.REVENUE_MARKETING_EVENTS);
  const afterRevenue = readValue(afterRoots.REVENUE_MARKETING_EVENTS);
  assert.deepEqual(afterRevenue.map(item => item.id), beforeRevenue.map(item => item.id));
  for (const id of ['rev_nhs_pilot', 'rev_nice_evidence', 'rev_procurement_delay']) {
    const before = beforeRevenue.find(item => item.id === id);
    const current = afterRevenue.find(item => item.id === id);
    assert.deepEqual(current.choices.map(choice => [choice.ap, choice.cost, choice.eff, choice.mood]), before.choices.map(choice => [choice.ap, choice.cost, choice.eff, choice.mood]));
  }
});

test('C4 está integrado ao build: o gerado reproduz o resultado do patch para as três raízes', () => {
  const after = c4Patch.apply(newsPatch.apply(source).html).html;
  const finalRoots = locateAll(html);
  const afterRoots = locateAll(after);
  for (const root of roots) assert.deepEqual(readValue(finalRoots[root]), readValue(afterRoots[root]), root);
  for (const id of ['pm_speech', 'data_privacy', 'nhs_approval', 'rev_nhs_pilot', 'rev_nice_evidence', 'rev_procurement_delay']) {
    assert.ok(html.includes('id: "' + id + '"'), id);
  }
  const shocks = readValue(finalRoots.SHOCKS);
  assert.deepEqual(shocks.economic.find(item => item.id === 'pm_speech').effects, { val: 100, mkt: 3, hr: 2 });
  assert.deepEqual(shocks.regulatory.find(item => item.id === 'data_privacy').effects, { hr: -2, cash: -30 });
  assert.deepEqual(shocks.regulatory.find(item => item.id === 'nhs_approval').effects, { mkt: 3, val: 50 });
});

test('C4 mantém a fonte imutável e registra o hash do gerado', () => {
  const sourceHash = crypto.createHash('sha256').update(source).digest('hex');
  assert.equal(sourceHash, 'a8ce3636c328828fb311a505ec38603345c9ac5f08ae1be8c01969818f1d8d61');
  assert.match(crypto.createHash('sha256').update(html).digest('hex'), /^[a-f0-9]{64}$/);
});

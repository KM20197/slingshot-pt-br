const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const fixture = JSON.parse(fs.readFileSync('tests/fixtures/c3-funder-paths.json', 'utf8'));
const structures = JSON.parse(fs.readFileSync('locales/structures.pt-BR.json', 'utf8'));
const relabels = JSON.parse(fs.readFileSync('locales/pathway-relabels.pt-BR.json', 'utf8'));
const html = fs.readFileSync('index.html', 'utf8');
const roots = ['FUNDERS', 'M2_FUNDERS', 'M3_FUNDERS', 'FUNDER_ADVICE', 'FOLLOW_ON_INVESTORS'];
const banned = /NHS|NICE|MHRA|FCA|FTSE 100|Innovate UK|British Business Bank|Dragons' Den|£/;
const target = key => {
  const [root, path] = key.split('|');
  return structures[root]?.strings?.[path]?.target;
};

test('C3 cobre 61 caminhos únicos e mantém os 32 caminhos de token sem instituição britânica', () => {
  assert.equal(fixture.totalUniquePaths, 61);
  assert.equal(fixture.token.length, 32);
  assert.equal(fixture.currency.length, 29);
  const union = new Set([...fixture.token, ...fixture.currency]);
  assert.equal(union.size, 61);
  for (const key of fixture.token) {
    const text = target(key);
    assert.equal(typeof text, 'string', key);
    assert.doesNotMatch(text, banned, key);
    assert.ok(html.includes(text), key);
  }
});

test('C3 normaliza a moeda nos 29 caminhos de D-2 e em todos os ramos de financiadores', () => {
  for (const key of fixture.currency) {
    const text = target(key);
    assert.equal(typeof text, 'string', key);
    assert.doesNotMatch(text, /£/, key);
    assert.match(text, /R\$/, key);
    assert.ok(html.includes(text), key);
  }
  for (const root of roots) {
    for (const [path, entry] of Object.entries(structures[root]?.strings || {})) {
      assert.doesNotMatch(entry.target, /£/, `${root}|${path}`);
    }
  }
  const modeStart = html.indexOf('modeFunder(f) {');
  const modeEnd = html.indexOf('modeBase(stage) {');
  assert.ok(modeStart >= 0 && modeEnd > modeStart, 'modeFunder ausente');
  const mode = html.slice(modeStart, modeEnd);
  assert.match(mode, /R\\\$\\s\?\(\\d\+\(\?:\\\.\\d\+\)\?\)\\s\?mil/);
  assert.ok(mode.includes("'R$ 350 mil'"));
  assert.doesNotMatch(mode, /£\d/);
});

test('C3 restringe o diff de FUNDER_ADVICE aos 14 caminhos declarados', () => {
  const advice = fixture.token.filter(key => key.startsWith('FUNDER_ADVICE|'));
  assert.equal(advice.length, 14);
  for (const key of advice) {
    const text = target(key);
    assert.equal(typeof text, 'string', key);
    assert.doesNotMatch(text, banned, key);
    assert.ok(html.includes(text), key);
  }
});

test('C3 preserva MILESTONES sem catálogo paralelo e mantém o relabel de 122 pares', () => {
  assert.equal(Object.keys(structures.MILESTONES?.strings || {}).length, 0);
  for (const name of ['Fluxo de atendimento organizado', 'Reposição e entrega organizadas', 'Capacidade ambulatorial acompanhada']) {
    assert.ok(html.includes(name), name);
  }
  const relabelCount =
    Object.values(relabels.pathwayTable.combos).reduce((total, entry) => total + entry.relabels.length, 0) +
    Object.values(relabels.pathwayTable.borrowed).reduce((total, entry) => total + entry.relabels.length, 0) +
    Object.values(relabels.neutralRelabels).reduce((total, list) => total + list.length, 0);
  assert.equal(relabelCount, 122);
  assert.equal(relabels.keyAliases, undefined);
  assert.ok(!JSON.stringify({ pathwayTable: relabels.pathwayTable, neutralRelabels: relabels.neutralRelabels }).includes('Reino Unido'));
});

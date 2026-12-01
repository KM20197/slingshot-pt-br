const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');

const fixture = JSON.parse(fs.readFileSync('tests/fixtures/c5-help-game-paths.json', 'utf8'));
const catalogue = JSON.parse(fs.readFileSync('locales/c5-help-game.pt-BR.json', 'utf8'));
const tutorials = JSON.parse(fs.readFileSync('locales/tutorial.pt-BR.json', 'utf8'));
const html = fs.readFileSync('index.html', 'utf8');
const source = fs.readFileSync('source/index.original.html');
const banned = /NHS|NICE|MHRA|FCA|FTSE 100|Innovate UK|UKRI|British Business Bank|Dragons' Den|£/;
const cataloguePaths = new Set([
  ...catalogue.entries.flatMap(entry => entry.paths),
  ...catalogue.preNeutralized.flatMap(entry => entry.paths)
]);

test('C5 mantém as 36 ocorrências do contrato em 33 caminhos e o catálogo cobre todas', () => {
  assert.equal(fixture.total, 36);
  assert.equal(fixture.rows.length, 36);
  assert.equal(fixture.uniquePaths, 33);
  assert.equal(fixture.replacementRows, 32);
  assert.equal(fixture.preNeutralizedRows, 4);
  assert.equal(fixture.replacementPaths, 30);
  assert.equal(fixture.preNeutralizedPaths, 3);
  assert.equal(catalogue.entries.length, 30);
  assert.equal(catalogue.preNeutralized.length, 3);
  assert.equal(fixture.rows.filter(row => row.root === 'class Game').length, 33);
  assert.equal(fixture.rows.filter(row => row.root === 'HTML').length, 2);
  assert.equal(fixture.rows.filter(row => row.root === 'script').length, 1);
  const renderRows = fixture.rows.filter(row => row.root === 'class Game' && row.path === 'renderGrantFundingModal');
  assert.equal(renderRows.length, 2);
  assert.notEqual(renderRows[0].catalogueEntry, renderRows[1].catalogueEntry);
  for (const row of fixture.rows) {
    assert.ok(cataloguePaths.has(row.root + '|' + row.path), row.root + '|' + row.path);
    if (row.status === 'replacement') {
      const entry = catalogue.entries[row.catalogueEntry];
      assert.ok(entry, row.path);
      assert.ok(entry.paths.includes(row.root + '|' + row.path), row.path);
      const replacement = entry.replacements[row.replacementIndex];
      assert.ok(replacement, row.path + ' par ' + row.replacementIndex);
      assert.ok(replacement.source.includes(row.token), row.token + ' ausente na âncora ' + row.replacementIndex + ' de ' + row.root + '|' + row.path);
    } else {
      const entry = catalogue.preNeutralized[row.preNeutralizedEntry];
      assert.ok(entry, row.path);
      assert.ok(entry.paths.includes(row.root + '|' + row.path), row.path);
    }
  }
});

test('C5 aplica cada substituição uma vez e remove os tokens dos alvos', () => {
  let replacements = 0;
  for (const entry of catalogue.entries) {
    for (const replacement of entry.replacements) {
      replacements += 1;
      assert.doesNotMatch(replacement.target, banned, entry.paths[0]);
      assert.ok(html.includes(replacement.target), entry.paths[0] + ' alvo ausente');
      assert.ok(!html.includes(replacement.source), entry.paths[0] + ' fonte remanescente');
    }
  }
  assert.equal(replacements, 35);
});

test('C5 preserva os caminhos já neutralizados por patches anteriores', () => {
  assert.doesNotMatch(JSON.stringify(tutorials.grants), banned);
  assert.ok(html.includes('Fomento e elegibilidade'), 'tópico grants ausente');
  const start = html.indexOf('id="helpContent-money"');
  const end = html.indexOf('id="helpContent-milestones"');
  assert.ok(start >= 0 && end > start, 'painel de ajuda financeira ausente');
  assert.doesNotMatch(html.slice(start, end), banned);
});

test('C5 preserva IDs, seletores, handlers, valores e geometria', () => {
  for (const marker of [
    "id: 'iuk_open'",
    "id: 'iuk_thematic'",
    "id: 'iuk_collab'",
    "id: 'iuk_contracts'",
    'amountRange: [75, 250]',
    'amountRange: [100, 350]',
    'amountRange: [150, 450]',
    'amountRange: [50, 200]',
    'fundableThreshold: 70',
    'fundedThreshold: 76',
    'id="helpContent-money"',
    'id="grantHelpModal"',
    'onclick="game.closeGrantHelpModal()"',
    '<rect x="698" y="54" width="58" height="20"'
  ]) {
    assert.ok(html.includes(marker), marker);
  }
  assert.ok(html.includes('>HEALTH</text>'));
  assert.ok(html.includes('A public health network just signed a R$ 2M contract...'));
  assert.ok(html.includes('<optgroup label="🇧🇷 National Grants (Public Innovation Agency)">'));
});

test('C5 mantém a fonte imutável e registra o hash do gerado', () => {
  const sourceHash = crypto.createHash('sha256').update(source).digest('hex');
  assert.equal(sourceHash, 'a8ce3636c328828fb311a505ec38603345c9ac5f08ae1be8c01969818f1d8d61');
  assert.match(crypto.createHash('sha256').update(html).digest('hex'), /^[a-f0-9]{64}$/);
});

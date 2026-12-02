'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),acorn=require('acorn'),walk=require('acorn-walk'),patch=require('../tools/news-context-patch.cjs'),cat=require('../locales/news-context.pt-BR.json');
const original=fs.readFileSync(require.resolve('../source/index.original.html'),'utf8');
const clean=n=>JSON.stringify(n,(k,v)=>['start','end','raw'].includes(k)?undefined:v);
function method(html){for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){if(/\bsrc\s*=|application\/ld\+json/i.test(m[1]))continue;let value;walk.simple(acorn.parse(m[2],{ecmaVersion:'latest'}),{MethodDefinition(n){if(n.key.name==='renderNews')value=n.value;}});if(value)return {node:value,code:m[2].slice(value.start,value.end)};}throw Error('renderNews ausente');}
test('NEWS replaces exactly141 literals; restoring sources reproduces the complete original AST',()=>{const r=patch.apply(original),after=patch.locate(r.html);assert.equal(r.reports[0].translations,141);for(const group of after.properties){const key=group.key.name??group.key.value;group.value.elements.forEach((n,i)=>{const item=cat.NEWS.strings[JSON.stringify([key,i])];assert.equal(n.value,item.target);n.value=item.source;});}assert.equal(clean(after),clean(patch.locate(original)));assert.equal(clean(method(original).node),clean(method(r.html).node));});
test('NEWS rejects stale sources, shape changes, missing/extra paths, numeric/currency drift, extra bullets and markup',()=>{const key='["hype",0]';for(const change of [c=>delete c.NEWS.strings[key],c=>c.NEWS.strings[key].source+='x',c=>c.NEWS.strings[key].target='Valor $151B •',c=>c.NEWS.strings[key].target+=' •',c=>c.NEWS.strings[key].target='<b>Texto</b> •',c=>c.NEWS.strings['["hype",18]']={source:'X',target:'Y •'}]){const c=structuredClone(cat);change(c);assert.throws(()=>patch.apply(original,c));}assert.throws(()=>patch.apply(original.replace('const NEWS = {','const NEWS = { extra: [],')));});
test('generated NEWS matches 141 targets with the 5-path C4 addendum; real extracted consumer preserves selection, fallback and all other state', () => {
  const addendum = new Map([
    ['["stable",16]', 'Pilotos de IA na rede pública mostram potencial •'],
    ['["uk",12]', 'Banco central observa o impacto da IA na inflação •'],
    ['["uk",13]', 'Regras do incentivo fiscal à P&D mudam de novo •'],
    ['["uk",14]', 'Pedido de fomento público tem 47 páginas •'],
    ['["uk",15]', 'Papelada do incentivo a investidores-anjo finalmente concluída •']
  ]);
  assert.equal(addendum.size, 5);
  const generated = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const node = patch.locate(generated), NEWS = {};
  for (const group of node.properties) {
    const key = group.key.name ?? group.key.value;
    NEWS[key] = group.value.elements.map((n, i) => {
      const path = JSON.stringify([key, i]);
      assert.equal(n.value, addendum.get(path) ?? cat.NEWS.strings[path].target);
      return n.value;
    });
  }
  const fn = method(generated);
  assert.equal(clean(fn.node), clean(method(original).node));
  for (const id of ['hype', 'winter', 'stable', 'unknown', undefined]) {
    let displayed = '', writes = 0;
    const document = { getElementById(key) { assert.equal(key, 'newsContent'); return { set textContent(s) { writes++; displayed = s; } }; } };
    const math = Object.create(Math); math.random = () => 0.5;
    const render = Function('NEWS', 'document', 'Math', 'return function' + fn.code)(NEWS, document, math);
    const state = { market: id ? { id } : null, cash: 123, turn: 4, save: { marker: 'untouched' } };
    const before = JSON.stringify(state);
    render.call(state);
    assert.equal(JSON.stringify(state), before);
    assert.equal(writes, 1);
    const expected = [...(NEWS[id] || NEWS.stable).slice(0, 6), ...NEWS.general.slice(0, 8), ...NEWS.uk.slice(0, 4), ...NEWS.default.slice(0, 4)].join(' ').repeat(2);
    assert.equal(displayed, expected);
  }
});

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {institutional,clinical,money}=require('./c2-tokens.cjs');

const inventory=JSON.parse(fs.readFileSync('locales/bmc-c2-paths.pt-BR.json','utf8'));
const paths=inventory.paths;
const catalogue=JSON.parse(fs.readFileSync('locales/structures.pt-BR.json','utf8')).BMC_DATA.strings;

const bySource=new Map();
for(const [key,entry] of Object.entries(catalogue)){
 if(!bySource.has(entry.source))bySource.set(entry.source,[]);
 bySource.get(entry.source).push({key,target:entry.target});
}
function keysOf(path){return JSON.parse(path);}

test('os 45 caminhos de BMC_DATA têm alvo limpo e preservam marcadores',()=>{
 assert.equal(paths.length,45);
 assert.equal(new Set(paths).size,45);
 for(const path of paths){
  const entry=catalogue[path];
  assert.ok(entry,`entrada ausente: ${path}`);
  assert.doesNotMatch(entry.target,institutional,path);
  assert.doesNotMatch(entry.target,clinical,path);
  assert.doesNotMatch(entry.target,money,path);
  assert.equal(entry.source.includes('[NEW]'),entry.target.includes('[NEW]'),path);
  assert.ok(entry.target.trim().length>0,path);
 }
});

test('o mesmo texto de origem gera o mesmo target em todos os caminhos do catálogo',()=>{
 for(const path of paths){
  const entry=catalogue[path];
  const targets=new Set(bySource.get(entry.source).map(item=>item.target));
  assert.equal(targets.size,1,`${path}: ${JSON.stringify([...targets])}`);
 }
});

test('initial e pivots.*.changes.*.remove usam o mesmo target para o mesmo texto',()=>{
 let checked=0;
 for(const path of paths){
  const keys=keysOf(path);
  if(keys[1]!=='pivots'||keys[3]!=='changes'||keys[keys.length-2]!=='remove')continue;
  const entry=catalogue[path];
  const initial=bySource.get(entry.source).filter(item=>keysOf(item.key)[1]==='initial');
  assert.ok(initial.length>0,`${path}: remoção sem texto inicial correspondente`);
  for(const item of initial)assert.equal(item.target,entry.target,`${path}: alvo divergente de ${item.key}`);
  checked+=1;
 }
 assert.equal(checked,11);
});

test('os 45 caminhos preservam a origem institucional que motivou a correção',()=>{
 for(const path of paths)assert.match(catalogue[path].source,institutional,path);
});

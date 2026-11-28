const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const acorn=require('acorn');
const walk=require('acorn-walk');
const {institutional,clinical,money,dirty,scan}=require('./c2-tokens.cjs');

function literal(node){
 if(node.type==='Literal')return node.value;
 if(node.type==='ArrayExpression')return node.elements.map(element=>element?literal(element):null);
 if(node.type==='ObjectExpression')return Object.fromEntries(node.properties.map(property=>[property.key.name??property.key.value,literal(property.value)]));
 throw new Error('Literal inesperado: '+node.type);
}
function extract(file,names){
 const found={};
 for(const match of fs.readFileSync(file,'utf8').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=/.test(match[1])||/application\/ld\+json/.test(match[1]))continue;
  walk.simple(acorn.parse(match[2],{ecmaVersion:'latest'}),{VariableDeclarator(node){
   if(names.includes(node.id?.name))found[node.id.name]=literal(node.init);
  }});
 }
 return found;
}
function get(root,path){return path.reduce((current,key)=>current?.[key],root);}
function shape(value){
 if(Array.isArray(value))return value.map(shape);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,shape(item)]));
 return typeof value;
}
function catalogEntries(catalogue,root){
 return Object.fromEntries(Object.entries(catalogue.VENTURE_MARKETS.strings).filter(([key])=>JSON.parse(key)[0]===root));
}

const source=extract('source/index.original.html',['VENTURE_MARKETS']).VENTURE_MARKETS;
const generated=extract('index.html',['VENTURE_MARKETS']).VENTURE_MARKETS;
const catalogue=JSON.parse(fs.readFileSync('locales/structures.pt-BR.json','utf8'));

test('subobjeto Aether preserva estrutura, níveis, ordem e IDs técnicos',()=>{
 assert.deepEqual(shape(generated.aether),shape(source.aether));
 assert.equal(generated.aether.current.id,source.aether.current.id);
 assert.equal(generated.aether.alternatives[2].id,source.aether.alternatives[2].id);
 assert.equal(generated.aether.current.levels.length,source.aether.current.levels.length);
 assert.equal(generated.aether.alternatives.length,source.aether.alternatives.length);
 for(let index=0;index<generated.aether.alternatives.length;index++)assert.equal(generated.aether.alternatives[index].levels.length,source.aether.alternatives[index].levels.length);
});

test('todas as folhas do subobjeto Aether estão limpas de instituição, clínica, £ e referência real',()=>{
 const found=dirty(generated.aether);
 assert.deepEqual(found,[],JSON.stringify(found,null,2));
});

test('catálogo do subobjeto Aether está aplicado e cobre todas as strings textuais',()=>{
 const entries=catalogEntries(catalogue,'aether');
 assert.equal(Object.keys(entries).length,60);
 for(const [key,entry] of Object.entries(entries)){
  const path=JSON.parse(key);
  assert.equal(get(generated,path),entry.target,key);
  assert.doesNotMatch(entry.target,institutional,key);
  assert.doesNotMatch(entry.target,clinical,key);
  assert.doesNotMatch(entry.target,money,key);
 }
 const structural=new Set(['id','risk','type','pivotType','funderView']);
 const leaves=scan(generated.aether).filter(item=>!structural.has(item.path[item.path.length-1]));
 for(const leaf of leaves){
  const key=JSON.stringify(['aether',...leaf.path]);
  assert.ok(entries[key],`folha sem catálogo: ${key}`);
 }
});

test('alternativas, níveis e insights citados na revisão não mantêm termos clínicos ou britânicos',()=>{
 for(const path of [
  ['current','levels',1,'insight'],
  ['current','levels',3,'insight'],
  ['current','customerInsights',0,'insight'],
  ['current','customerInsights',3,'insight'],
  ['current','customerInsights',4,'insight'],
  ['alternatives',0,'levels',0,'insight'],
  ['alternatives',0,'description'],
  ['alternatives',2,'name'],
  ['alternatives',2,'description'],
  ['alternatives',2,'levels',0,'insight'],
  ['alternatives',2,'levels',2,'insight']
 ]){
  const value=get(generated.aether,path);
  assert.equal(typeof value,'string',path.join('.'));
  assert.doesNotMatch(value,institutional,path.join('.'));
  assert.doesNotMatch(value,clinical,path.join('.'));
  assert.doesNotMatch(value,money,path.join('.'));
 }
});

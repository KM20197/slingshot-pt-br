const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const acorn=require('acorn');
const walk=require('acorn-walk');

const html=fs.readFileSync('index.html','utf8');
const sourceHtml=fs.readFileSync('source/index.original.html','utf8');
const catalogue=JSON.parse(fs.readFileSync('locales/pathway-relabels.pt-BR.json','utf8'));
const banned=/\b(NHS|MHRA|NICE|NCSC|GCHQ|FCA|ICO|HMRC|Innovate UK|UKRI|British Business Bank|EIS|Home Office|SUS|ANVISA|CONITEC|CVM|GSI|DSIC|ANPD|Receita Federal|UK|Reino Unido|Inglaterra|Londres|Grã-Bretanha)\b/i;
const money=/£/;

function literal(node){
 if(node.type==='Literal')return node.value;
 if(node.type==='ArrayExpression')return node.elements.map(element=>element?literal(element):null);
 if(node.type==='ObjectExpression')return Object.fromEntries(node.properties.map(property=>[property.key.name??property.key.value,literal(property.value)]));
 throw new Error(`Literal inesperado: ${node.type}`);
}
function collect(html,names,insideFunction){
 const found={};
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=/.test(match[1])||/application\/ld\+json/.test(match[1]))continue;
  const ast=acorn.parse(match[2],{ecmaVersion:'latest'});
  const visit=insideFunction?walk.ancestor:walk.simple;
  visit(ast,{VariableDeclarator(node,ancestors){
   if(!names.includes(node.id?.name))return;
   if(insideFunction&&!ancestors.some(ancestor=>/Function/.test(ancestor.type)))return;
   assert.equal(found[node.id?.name],undefined,`declaração duplicada de ${node.id?.name}`);
   found[node.id.name]=literal(node.init);
  }});
 }
 return found;
}
function hash(value){return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function stringsOf(...values){
 const set=new Set();
 (function collect(value){
  if(typeof value==='string'){set.add(value);return;}
  if(Array.isArray(value)){value.forEach(collect);return;}
  if(value&&typeof value==='object')Object.values(value).forEach(collect);
 })(values);
 return set;
}
function relabelGroups(tables,catalogue){
 const groups=[];
 for(const [combo,entry] of Object.entries(catalogue.pathwayTable.combos)){
  groups.push({origin:`combo:${combo}`,pool:entry.a,source:tables.PATHWAY_TABLE.combos[combo].relabels,target:entry.relabels});
 }
 for(const [industry,entry] of Object.entries(catalogue.pathwayTable.borrowed)){
  groups.push({origin:`borrowed:${industry}`,pool:entry.pool,source:tables.PATHWAY_TABLE.borrowed[industry].relabels,target:entry.relabels});
 }
 for(const [pool,target] of Object.entries(catalogue.neutralRelabels)){
  groups.push({origin:'neutral',pool,source:tables.NEUTRAL_RELABELS[pool],target});
 }
 return groups;
}

test('tabelas geradas correspondem ao catálogo e reconciliam todos os pares da fonte',()=>{
 const generated=collect(html,['PATHWAY_TABLE','NEUTRAL_RELABELS'],true);
 const source=collect(sourceHtml,['PATHWAY_TABLE','NEUTRAL_RELABELS'],true);
 assert.deepEqual(generated.PATHWAY_TABLE,catalogue.pathwayTable);
 assert.deepEqual(generated.NEUTRAL_RELABELS,catalogue.neutralRelabels);
 assert.equal(hash({PATHWAY_TABLE:source.PATHWAY_TABLE,NEUTRAL_RELABELS:source.NEUTRAL_RELABELS}),catalogue.sourceTableSha256);
 const counts={
  combos:Object.values(generated.PATHWAY_TABLE.combos).reduce((total,entry)=>total+entry.relabels.length,0),
  borrowed:Object.values(generated.PATHWAY_TABLE.borrowed).reduce((total,entry)=>total+entry.relabels.length,0),
  neutral:Object.values(generated.NEUTRAL_RELABELS).reduce((total,list)=>total+list.length,0)
 };
 assert.deepEqual(counts,catalogue.retained);
 assert.deepEqual(counts,{combos:24,borrowed:59,neutral:39});
 const sourceCounts={
  combos:Object.values(source.PATHWAY_TABLE.combos).reduce((total,entry)=>total+entry.relabels.length,0),
  borrowed:Object.values(source.PATHWAY_TABLE.borrowed).reduce((total,entry)=>total+entry.relabels.length,0),
  neutral:Object.values(source.NEUTRAL_RELABELS).reduce((total,list)=>total+list.length,0)
 };
 assert.deepEqual(sourceCounts,{combos:25,borrowed:73,neutral:59});
 const retained=counts.combos+counts.borrowed+counts.neutral;
 const sourceTotal=sourceCounts.combos+sourceCounts.borrowed+sourceCounts.neutral;
 assert.equal(retained,122);
 assert.equal(sourceTotal,retained+catalogue.dropped.length+catalogue.collisions.length);
 assert.equal(sourceTotal,157);
 assert.notDeepEqual(generated.PATHWAY_TABLE,source.PATHWAY_TABLE);
});

test('cada chave retida existe nos dados do próprio pool e altera uma string exibida',()=>{
 const data=collect(html,['MILESTONES','BMC_DATA','VENTURE_MARKETS'],false);
 assert.deepEqual(Object.keys(data).sort(),['BMC_DATA','MILESTONES','VENTURE_MARKETS']);
 const source=collect(sourceHtml,['PATHWAY_TABLE','NEUTRAL_RELABELS'],true);
 const groups=relabelGroups(source,catalogue);
 let checked=0;
 for(const group of groups){
  const poolStrings=stringsOf(data.MILESTONES?.[group.pool],data.BMC_DATA?.[group.pool],data.VENTURE_MARKETS?.[group.pool]);
  for(const [key,value] of group.target){
   assert.equal(typeof key,'string',`${group.origin}/${group.pool}: chave vazia`);
   assert.equal(typeof value,'string',`${group.origin}/${group.pool}: valor vazio`);
   assert.notEqual(key,value,`${group.origin}/${group.pool}: par no-op em ${key}`);
   assert.ok(poolStrings.has(key),`${group.origin}/${group.pool}: chave sem alvo efetivo em ${JSON.stringify(key)}`);
   checked+=1;
  }
 }
 assert.equal(checked,122);
});

test('descartes e colisões estão registrados, ordenados e reconciliados com a fonte',()=>{
 assert.equal(catalogue.dropped.length,11);
 assert.equal(catalogue.collisions.length,24);
 const source=collect(sourceHtml,['PATHWAY_TABLE','NEUTRAL_RELABELS'],true);
 const groups=relabelGroups(source,catalogue);
 const sourceByOrigin=new Map(groups.map(group=>[`${group.origin}|${group.pool}`,group]));
 const targetKeys=new Map();
 for(const group of groups){
  const keys=group.target.map(pair=>pair[0]);
  assert.equal(new Set(keys).size,keys.length,`${group.origin}/${group.pool}: chave duplicada no alvo`);
  targetKeys.set(`${group.origin}|${group.pool}`,keys);
 }
 for(const entry of catalogue.dropped){
  const group=sourceByOrigin.get(`${entry.origin}|${entry.pool}`);
  assert.ok(group,`descarte sem origem: ${JSON.stringify(entry)}`);
  assert.ok(group.source.some(pair=>pair[0]===entry.key),`descarte não pertence à fonte: ${JSON.stringify(entry)}`);
  assert.equal(typeof entry.value,'string');
  assert.ok(entry.reason);
 }
 for(const entry of catalogue.collisions){
  const group=sourceByOrigin.get(`${entry.origin}|${entry.pool}`);
  assert.ok(group,`colisão sem origem: ${JSON.stringify(entry)}`);
  const sourceKeys=group.source.map(pair=>pair[0]);
  assert.ok(sourceKeys.includes(entry.kept),`colisão mantém chave ausente: ${JSON.stringify(entry)}`);
  assert.ok(sourceKeys.includes(entry.dropped),`colisão descarta chave ausente: ${JSON.stringify(entry)}`);
  assert.notEqual(entry.kept,entry.dropped);
  const keys=targetKeys.get(`${entry.origin}|${entry.pool}`);
  assert.equal(keys.filter(key=>key===entry.key).length,1,`colisão sem par representante: ${JSON.stringify(entry)}`);
 }
});

test('relabel não é no-op e não reintroduz instituições ou termos clínicos',()=>{
 const source=collect(sourceHtml,['PATHWAY_TABLE','NEUTRAL_RELABELS'],true);
 const groups=relabelGroups(source,catalogue);
 let pairs=0;
 for(const group of groups){
  const sourceKeys=new Set(group.source.map(pair=>pair[0]));
  for(const [key,value] of group.target){
   assert.equal(sourceKeys.has(key),false,`${group.origin}/${group.pool}: chave ainda em inglês ${JSON.stringify(key)}`);
   assert.doesNotMatch(key,banned,`${group.origin}/${group.pool}: token institucional na chave`);
   assert.doesNotMatch(value,banned,`${group.origin}/${group.pool}: token institucional no valor`);
   assert.doesNotMatch(value,money,`${group.origin}/${group.pool}: moeda britânica no valor`);
   pairs+=1;
  }
 }
 assert.equal(pairs,122);
});
test('chaves legais e educacionais foram renomeadas, sem alias residual',()=>{
 const tables=JSON.stringify({pathwayTable:catalogue.pathwayTable,neutralRelabels:catalogue.neutralRelabels});
 assert.ok(!tables.includes('Reino Unido'),'tabela de relabel ainda contém “Reino Unido”');
 assert.ok(!tables.includes('Escolas do Reino Unido'),'chave antiga de edu ainda presente');
 assert.equal(catalogue.keyAliases,undefined,'aliases não devem existir após a renomeação');
 const source=collect(sourceHtml,['PATHWAY_TABLE','NEUTRAL_RELABELS'],true);
 const groups=relabelGroups(source,catalogue);
 const keys=new Set(groups.flatMap(group=>group.target.map(pair=>pair[0])));
 assert.ok(keys.has('Escritórios de advocacia nacionais'),'chave legal renomeada ausente');
 assert.ok(keys.has('Escolas nacionais'),'chave edu renomeada ausente');
 const structures=JSON.parse(fs.readFileSync('locales/structures.pt-BR.json','utf8'));
 assert.equal(structures.VENTURE_MARKETS.strings['["legal","current","name"]'].target,'Escritórios de advocacia nacionais');
 assert.equal(structures.VENTURE_MARKETS.strings['["edu","current","name"]'].target,'Escolas nacionais');
});

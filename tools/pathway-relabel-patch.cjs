const crypto=require('node:crypto');
const acorn=require('acorn');
const walk=require('acorn-walk');
const catalogue=require('../locales/pathway-relabels.pt-BR.json');

const literalValue=value=>JSON.stringify(value).replaceAll('<','\\u003c');

function value(node){
 if(node.type==='Literal')return node.value;
 if(node.type==='ArrayExpression')return node.elements.map(element=>element?value(element):null);
 if(node.type==='ObjectExpression')return Object.fromEntries(node.properties.map(property=>[property.key.name??property.key.value,value(property.value)]));
 throw new Error(`Literal inesperado: ${node.type}`);
}
function hash(value){return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function sameOrder(label,actual,expected){
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(`${label}: chaves ou ordem divergentes.`);
}
function pairsSum(lists){return lists.reduce((total,list)=>total+list.length,0);}
function validatePairs(label,relabels){
 if(!Array.isArray(relabels))throw new Error(`${label}: relabels não é array.`);
 const keys=new Set();
 for(const pair of relabels){
  if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string'||!pair[0]||!pair[1])throw new Error(`${label}: par inválido ${JSON.stringify(pair)}.`);
  if(keys.has(pair[0]))throw new Error(`${label}: chave duplicada ${JSON.stringify(pair[0])}.`);
  keys.add(pair[0]);
 }
}
function tables(html){
 const found={};
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=/.test(match[1])||/application\/ld\+json/.test(match[1]))continue;
  const offset=match.index+match[0].indexOf('>')+1;
  const ast=acorn.parse(match[2],{ecmaVersion:'latest'});
  walk.ancestor(ast,{VariableDeclarator(node,ancestors){
   if(!['PATHWAY_TABLE','NEUTRAL_RELABELS'].includes(node.id?.name))return;
   if(!ancestors.some(ancestor=>/Function/.test(ancestor.type)))return;
   if(found[node.id.name])throw new Error(`Declaração duplicada de ${node.id.name}.`);
   found[node.id.name]={node,offset,value:value(node.init)};
  }});
 }
 if(!found.PATHWAY_TABLE||!found.NEUTRAL_RELABELS)throw new Error('PATHWAY_TABLE ou NEUTRAL_RELABELS ausente.');
 return found;
}
function validate(source,generated){
 if(hash({PATHWAY_TABLE:source.PATHWAY_TABLE,NEUTRAL_RELABELS:source.NEUTRAL_RELABELS})!==catalogue.sourceTableSha256)throw new Error('Tabelas de relabel da fonte divergem do catálogo.');
 sameOrder('PATHWAY_TABLE',Object.keys(source.PATHWAY_TABLE),['combos','borrowed']);
 sameOrder('combos',Object.keys(source.PATHWAY_TABLE.combos),Object.keys(generated.pathwayTable.combos));
 sameOrder('borrowed',Object.keys(source.PATHWAY_TABLE.borrowed),Object.keys(generated.pathwayTable.borrowed));
 sameOrder('NEUTRAL_RELABELS',Object.keys(source.NEUTRAL_RELABELS),Object.keys(generated.neutralRelabels));
 const comboCounts={combos:0,borrowed:0,neutral:0};
 for(const [combo,entry] of Object.entries(generated.pathwayTable.combos)){
  const original=source.PATHWAY_TABLE.combos[combo];
  if(entry.a!==original.a||entry.b!==original.b)throw new Error(`Combinação ${combo}: pools alterados.`);
  validatePairs(`combos.${combo}`,entry.relabels);
  if(entry.relabels.length>original.relabels.length)throw new Error(`Combinação ${combo}: pares inventados.`);
  comboCounts.combos+=entry.relabels.length;
 }
 for(const [industry,entry] of Object.entries(generated.pathwayTable.borrowed)){
  const original=source.PATHWAY_TABLE.borrowed[industry];
  if(entry.pool!==original.pool)throw new Error(`Indústria ${industry}: pool alterado.`);
  validatePairs(`borrowed.${industry}`,entry.relabels);
  if(entry.relabels.length>original.relabels.length)throw new Error(`Indústria ${industry}: pares inventados.`);
  comboCounts.borrowed+=entry.relabels.length;
 }
 for(const [pool,relabels] of Object.entries(generated.neutralRelabels)){
  validatePairs(`neutral.${pool}`,relabels);
  if(relabels.length>source.NEUTRAL_RELABELS[pool].length)throw new Error(`Pool ${pool}: pares inventados.`);
  comboCounts.neutral+=relabels.length;
 }
 if(JSON.stringify(comboCounts)!==JSON.stringify(catalogue.retained))throw new Error(`Contagens retidas divergem: ${JSON.stringify(comboCounts)}.`);
 if(!Array.isArray(catalogue.dropped)||catalogue.dropped.length!==11)throw new Error('Catálogo deve registrar 11 descartes.');
 if(!Array.isArray(catalogue.collisions)||catalogue.collisions.length!==24)throw new Error('Catálogo deve registrar 24 colisões.');
 return comboCounts;
}
function apply(html){
 const source=tables(html);
 const generated={pathwayTable:catalogue.pathwayTable,neutralRelabels:catalogue.neutralRelabels};
 validate({PATHWAY_TABLE:source.PATHWAY_TABLE.value,NEUTRAL_RELABELS:source.NEUTRAL_RELABELS.value},generated);
 const edits=[
  {start:source.PATHWAY_TABLE.offset+source.PATHWAY_TABLE.node.init.start,end:source.PATHWAY_TABLE.offset+source.PATHWAY_TABLE.node.init.end,text:literalValue(catalogue.pathwayTable)},
  {start:source.NEUTRAL_RELABELS.offset+source.NEUTRAL_RELABELS.node.init.start,end:source.NEUTRAL_RELABELS.offset+source.NEUTRAL_RELABELS.node.init.end,text:literalValue(catalogue.neutralRelabels)}
 ];
 for(const edit of edits.sort((a,b)=>b.start-a.start))html=html.slice(0,edit.start)+edit.text+html.slice(edit.end);
 return html;
}
module.exports={apply};

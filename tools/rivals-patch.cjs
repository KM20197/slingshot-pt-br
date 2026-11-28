const crypto=require('node:crypto');
const acorn=require('acorn');
const walk=require('acorn-walk');
const catalogue=require('../locales/rivals.pt-BR.json');

const literalValue=value=>JSON.stringify(value).replaceAll('<','\\u003c');
const banned=/\b(NHS|MHRA|NICE|NCSC|GCHQ|FCA|ICO|HMRC|Innovate UK|UKRI|British Business Bank|EIS|Home Office|SUS|ANVISA|CONITEC|CVM|GSI|DSIC|ANPD|Receita Federal)\b/i;
const clinical=/\b(diagn[oó]stic|triagem|cl[ií]nic|paciente|m[eé]dic|physician|clinical|patient|diagnos|cancer|terapia|prescri)\w*/i;
const real=/\b(Cambridge|Wellcome|Sanger|Nature|DeepMind|Isomorphic|AstraZeneca|Roche|Novartis|Lonza|Oxford|Stanford|Berkeley|Illumina|Moderna|Cheltenham|Sandhurst|Imperial|BAE|Whitehall|Bristol|Crown Commercial Service|MOD|Five Eyes|Europol|Delft|Booking\.com|SAP|NIS2|Brexit|London|Kings Cross|UK|Reino Unido)\b/i;

function value(node){
 if(node.type==='Literal')return node.value;
 if(node.type==='ArrayExpression')return node.elements.map(element=>element?value(element):null);
 if(node.type==='ObjectExpression')return Object.fromEntries(node.properties.map(property=>[property.key.name??property.key.value,value(property.value)]));
 throw new Error(`Literal inesperado: ${node.type}`);
}
function hash(value){return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function equal(actual,expected,label){
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(`${label}: valor divergente.`);
}
function keysOf(value){return Object.keys(value).sort();}
function nodeAt(root,keys){
 let node=root;
 for(const key of keys){
  if(typeof key==='number')node=node.elements[key];
  else node=node.properties.find(property=>(property.key.name??property.key.value)===key)?.value;
  if(!node)throw new Error(`Caminho ausente: ${String(key)}.`);
 }
 return node;
}
function valueAt(root,keys){let current=root;for(const key of keys)current=current[key];return current;}
function structureCheck(label,source,target){
 equal(keysOf(target),keysOf(source),`${label}.campos`);
 equal(keysOf(target.ceo),keysOf(source.ceo),`${label}.ceo.campos`);
 equal(source.team.length,target.team.length,`${label}.team.tamanho`);
 source.team.forEach((member,index)=>equal(keysOf(target.team[index]),keysOf(member),`${label}.team.${index}.campos`));
 equal(keysOf(target.funder),keysOf(source.funder),`${label}.funder.campos`);
 equal(source.milestones.length,target.milestones.length,`${label}.milestones.tamanho`);
 source.milestones.forEach((milestone,index)=>{
  equal(keysOf(target.milestones[index]),keysOf(milestone),`${label}.milestones.${index}.campos`);
  equal(target.milestones[index].status,milestone.status,`${label}.milestones.${index}.status`);
  equal(target.milestones[index].quarter,milestone.quarter,`${label}.milestones.${index}.quarter`);
 });
 equal(source.strengths.length,target.strengths.length,`${label}.strengths.tamanho`);
 equal(source.weaknesses.length,target.weaknesses.length,`${label}.weaknesses.tamanho`);
}
function stripIds(value){
 if(Array.isArray(value))return value.map(stripIds);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='id').map(([key,item])=>[key,stripIds(item)]));
 return value;
}
function tokenCheck(label,target){
 const text=JSON.stringify(stripIds(target));
 if(banned.test(text))throw new Error(`${label}: token institucional no alvo.`);
 if(clinical.test(text))throw new Error(`${label}: termo clínico no alvo.`);
 if(real.test(text))throw new Error(`${label}: referência real no alvo.`);
}
function declarations(html){
 const found={};
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=/.test(match[1])||/application\/ld\+json/.test(match[1]))continue;
  const offset=match.index+match[0].indexOf('>')+1;
  const ast=acorn.parse(match[2],{ecmaVersion:'latest'});
  walk.simple(ast,{VariableDeclarator(node){
   if(!['RIVALS','PIVOT_RIVALS'].includes(node.id?.name))return;
   if(found[node.id.name])throw new Error(`Declaração duplicada de ${node.id.name}.`);
   found[node.id.name]={node,offset,value:value(node.init)};
  }});
 }
 if(!found.RIVALS||!found.PIVOT_RIVALS)throw new Error('RIVALS ou PIVOT_RIVALS ausente.');
 return found;
}
function apply(html){
 const source=declarations(html);
 const root=source.PIVOT_RIVALS.value;
 const sourceValues={RIVALS:source.RIVALS.value,PIVOT_RIVALS:root};
 if(hash(sourceValues)!==catalogue.sourceTableSha256)throw new Error('RIVALS/PIVOT_RIVALS da fonte divergem do catálogo.');
 if(catalogue.paths.length!==15)throw new Error('Catálogo deve cobrir 15 caminhos.');
 if(catalogue.objects.length!==5)throw new Error('Catálogo deve substituir 5 objetos.');
 const edits=[];
 for(const spec of catalogue.objects){
  const keys=spec.path.replace(/^RIVALS\./,'').replace(/^PIVOT_RIVALS\./,'').split('.').map(part=>/^\d+$/.test(part)?Number(part):part);
  const declaration=spec.path.startsWith('PIVOT_RIVALS.')?source.PIVOT_RIVALS:source.RIVALS;
  const localKeys=keys;
  const node=nodeAt(declaration.node.init,localKeys);
  const current=valueAt(spec.path.startsWith('PIVOT_RIVALS.')?root:source.RIVALS.value,localKeys);
  if(node.type!=='ObjectExpression')throw new Error(`${spec.path}: alvo não é objeto.`);
  if(hash(current)!==spec.sourceSha256)throw new Error(`${spec.path}: hash de origem divergente.`);
  equal(spec.value.id,current.id,`${spec.path}.id`);
  equal(spec.value.scores,current.scores,`${spec.path}.scores`);
  for(const field of ['style','status','founded','employees'])equal(spec.value[field],current[field],`${spec.path}.${field}`);
  structureCheck(spec.path,current,spec.value);
  tokenCheck(spec.path,spec.value);
  const covered=catalogue.paths.filter(path=>path.path.startsWith(`${spec.path}.`));
  equal(covered.length,spec.replacesPaths.length,`${spec.path}.caminhos`);
  for(const path of covered){
   const pathKeys=path.path.slice(spec.path.length+1).split('.').map(part=>/^\d+$/.test(part)?Number(part):part);
   equal(valueAt(current,pathKeys),path.sourceText,`${path.path}.origem`);
   equal(valueAt(spec.value,pathKeys),path.target,`${path.path}.alvo`);
  }
  edits.push({start:declaration.offset+node.start,end:declaration.offset+node.end,text:literalValue(spec.value)});
 }
 if(new Set(edits.map(edit=>edit.start)).size!==edits.length)throw new Error('Substituições sobrepostas.');
 for(const edit of edits.sort((a,b)=>b.start-a.start))html=html.slice(0,edit.start)+edit.text+html.slice(edit.end);
 return html;
}
module.exports={apply};

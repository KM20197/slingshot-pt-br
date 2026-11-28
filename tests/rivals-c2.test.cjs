const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const acorn=require('acorn');
const walk=require('acorn-walk');

const html=fs.readFileSync('index.html','utf8');
const sourceHtml=fs.readFileSync('source/index.original.html','utf8');
const catalogue=JSON.parse(fs.readFileSync('locales/rivals.pt-BR.json','utf8'));
const banned=/\b(NHS|MHRA|NICE|NCSC|GCHQ|FCA|ICO|HMRC|Innovate UK|UKRI|British Business Bank|EIS|Home Office|SUS|ANVISA|CONITEC|CVM|GSI|DSIC|ANPD|Receita Federal)\b/i;
const clinical=/\b(diagn[oó]stic|triagem|cl[ií]nic|paciente|m[eé]dic|physician|clinical|patient|diagnos|cancer|terapia|prescri)\w*/i;
const real=/\b(Cambridge|Wellcome|Sanger|Nature|DeepMind|Isomorphic|AstraZeneca|Roche|Novartis|Lonza|Oxford|Stanford|Berkeley|Illumina|Moderna|Cheltenham|Sandhurst|Imperial|BAE|Whitehall|Bristol|Crown Commercial Service|MOD|Five Eyes|Europol|Delft|Booking\.com|SAP|NIS2|Brexit|London|Kings Cross|UK|Reino Unido)\b/i;

function literal(node){
 if(node.type==='Literal')return node.value;
 if(node.type==='ArrayExpression')return node.elements.map(element=>element?literal(element):null);
 if(node.type==='ObjectExpression')return Object.fromEntries(node.properties.map(property=>[property.key.name??property.key.value,literal(property.value)]));
 throw new Error(`Literal inesperado: ${node.type}`);
}
function collect(html){
 const found={};
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=/.test(match[1])||/application\/ld\+json/.test(match[1]))continue;
  walk.simple(acorn.parse(match[2],{ecmaVersion:'latest'}),{VariableDeclarator(node){
   if(!['RIVALS','PIVOT_RIVALS'].includes(node.id?.name))return;
   assert.equal(found[node.id?.name],undefined,`declaração duplicada de ${node.id?.name}`);
   found[node.id.name]=literal(node.init);
  }});
 }
 assert.ok(found.RIVALS&&found.PIVOT_RIVALS);
 return found;
}
function hash(value){return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function stripIds(value){
 if(Array.isArray(value))return value.map(stripIds);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='id').map(([key,item])=>[key,stripIds(item)]));
 return value;
}
function at(root,path){
 return path.split('.').reduce((current,key)=>current[key],root);
}
function sortedKeys(value){return Object.keys(value).sort();}
function checkStructure(label,source,target){
 assert.deepEqual(sortedKeys(target),sortedKeys(source),`${label}: campos`);
 assert.deepEqual(sortedKeys(target.ceo),sortedKeys(source.ceo),`${label}: campos do CEO`);
 assert.equal(target.team.length,source.team.length,`${label}: tamanho da equipe`);
 source.team.forEach((member,index)=>assert.deepEqual(sortedKeys(target.team[index]),sortedKeys(member),`${label}: campos da equipe ${index}`));
 assert.deepEqual(sortedKeys(target.funder),sortedKeys(source.funder),`${label}: campos do financiador`);
 assert.equal(target.milestones.length,source.milestones.length,`${label}: tamanho dos marcos`);
 source.milestones.forEach((milestone,index)=>{
  assert.deepEqual(sortedKeys(target.milestones[index]),sortedKeys(milestone),`${label}: campos do marco ${index}`);
  assert.equal(target.milestones[index].status,milestone.status,`${label}: status do marco ${index}`);
  assert.equal(target.milestones[index].quarter,milestone.quarter,`${label}: trimestre do marco ${index}`);
 });
 assert.equal(target.strengths.length,source.strengths.length,`${label}: forças`);
 assert.equal(target.weaknesses.length,source.weaknesses.length,`${label}: fraquezas`);
}

test('cinco objetos gerados correspondem ao catálogo e preservam IDs, notas e estrutura',()=>{
 const source=collect(sourceHtml);
 const generated=collect(html);
 assert.equal(hash({RIVALS:source.RIVALS,PIVOT_RIVALS:source.PIVOT_RIVALS}),catalogue.sourceTableSha256);
 assert.equal(catalogue.paths.length,15);
 assert.equal(catalogue.objects.length,5);
 for(const spec of catalogue.objects){
  const sourceObject=at(source,spec.path);
  const generatedObject=at(generated,spec.path);
  assert.equal(hash(sourceObject),spec.sourceSha256,`${spec.path}: hash de origem`);
  assert.deepEqual(generatedObject,spec.value,`${spec.path}: objeto gerado`);
  assert.equal(generatedObject.id,sourceObject.id,`${spec.path}: ID`);
  assert.deepEqual(generatedObject.scores,sourceObject.scores,`${spec.path}: pontuações`);
  for(const field of ['style','status','founded','employees'])assert.equal(generatedObject[field],sourceObject[field],`${spec.path}: ${field}`);
  checkStructure(spec.path,sourceObject,generatedObject);
 }
});

test('os quinze caminhos inventariados estão cobertos e sem tokens proibidos',()=>{
 const generated=collect(html);
 let covered=0;
 for(const spec of catalogue.objects){
  const object=at(generated,spec.path);
  const text=JSON.stringify(stripIds(object));
  assert.doesNotMatch(text,banned,`${spec.path}: instituição real`);
  assert.doesNotMatch(text,clinical,`${spec.path}: termo clínico`);
  assert.doesNotMatch(text,real,`${spec.path}: referência real`);
  for(const path of catalogue.paths.filter(item=>item.path.startsWith(`${spec.path}.`))){
   const value=at(generated,path.path);
   assert.equal(value,path.target,`${path.path}: alvo`);
   assert.equal(typeof value,'string');
   covered+=1;
  }
 }
 assert.equal(covered,15);
});

test('demais concorrentes e pivôs permanecem inalterados',()=>{
 const source=collect(sourceHtml);
 const generated=collect(html);
 const expected=structuredClone(source);
 expected.RIVALS.aether[0]=catalogue.objects.find(spec=>spec.path==='RIVALS.aether.0').value;
 expected.RIVALS.cyber[0]=catalogue.objects.find(spec=>spec.path==='RIVALS.cyber.0').value;
 expected.RIVALS.cyber[1]=catalogue.objects.find(spec=>spec.path==='RIVALS.cyber.1').value;
 expected.PIVOT_RIVALS.aether.problem=catalogue.objects.find(spec=>spec.path==='PIVOT_RIVALS.aether.problem').value;
 expected.PIVOT_RIVALS.aether.customer=catalogue.objects.find(spec=>spec.path==='PIVOT_RIVALS.aether.customer').value;
 assert.deepEqual(generated.RIVALS,expected.RIVALS);
 assert.deepEqual(generated.PIVOT_RIVALS,expected.PIVOT_RIVALS);
});

const englishResidue=/\b(the|and|with|for|more|than|tests|series|consumer|raised|growth|leader|marketer|scientist|everything|former|chief|vice|partnerships|government|engineering|sales|built|national|trusted|justified)\b/i;
const proseKeys=new Set(['desc','personality','background','quote','role','type','raised','funded','location']);
const listKeys=new Set(['strengths','weaknesses']);
function proseLeaves(object){
 const leaves=[];
 (function walk(value,path,key){
  if(typeof value==='string'){
   const milestoneName=path.length>=2&&path[path.length-2]==='milestones'&&path[path.length-1]==='name';
   if(proseKeys.has(key)||listKeys.has(key)||milestoneName)leaves.push({path:path.join('.'),value});
   return;
  }
  if(Array.isArray(value)){value.forEach((item,index)=>walk(item,[...path,index],key));return;}
  if(value&&typeof value==='object')for(const [childKey,item]of Object.entries(value))walk(item,[...path,childKey],childKey);
 })(object,[],null);
 return leaves;
}
test('os cinco objetos não mantêm resíduo de inglês nem moeda estrangeira',()=>{
 const generated=collect(html);
 let checked=0;
 for(const spec of catalogue.objects){
  const object=at(generated,spec.path);
  assert.match(object.funded,/^Série [A-Z]$/,`${spec.path}: estágio de captação em português`);
  const leaves=proseLeaves(object);
  assert.ok(leaves.length>=10,`${spec.path}: ${leaves.length} campos de texto verificados`);
  for(const leaf of leaves){
   assert.doesNotMatch(leaf.value,englishResidue,`${spec.path}.${leaf.path}: resíduo de inglês`);
   assert.doesNotMatch(leaf.value.replaceAll('R$',''),/[$£]/,`${spec.path}.${leaf.path}: moeda estrangeira`);
   checked+=1;
  }
 }
 assert.ok(checked>=60,`${checked} campos de texto verificados`);
});

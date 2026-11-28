const institutional=/\b(NHS|MHRA|NICE|NCSC|GCHQ|FCA|ICO|HMRC|Innovate UK|UKRI|British Business Bank|EIS|Home Office|SUS|ANVISA|CONITEC|CVM|GSI|DSIC|ANPD|Receita Federal|FTSE 100|UK|Reino Unido|Inglaterra|Londres|Grã-Bretanha)\b/i;
const clinical=/\b(diagn[oó]stic|triagem|cl[ií]nic|paciente|m[eé]dic|physician|clinical|patient|diagnos|cancer|terapia|prescri|PACS|UKCA)\w*/i;
const money=/£/;
const real=/\b(Cambridge|Wellcome|Sanger|Nature|DeepMind|Isomorphic|AstraZeneca|Roche|Novartis|Lonza|Oxford|Stanford|Berkeley|Illumina|Moderna|Cheltenham|Sandhurst|Imperial|BAE|Whitehall|Bristol|Crown Commercial Service|MOD|Five Eyes|Europol|Delft|Booking\.com|SAP|NIS2|Brexit|London|Kings Cross|San Francisco|Noom|Calm|Peloton|One Medical)\b/i;

function scan(value,{skipIds=true}={}){
 const found=[];
 (function visit(current,path){
  if(typeof current==='string'){found.push({path,value:current});return;}
  if(Array.isArray(current)){current.forEach((item,index)=>visit(item,[...path,index]));return;}
  if(current&&typeof current==='object')for(const [key,item] of Object.entries(current)){
   if(skipIds&&key==='id')continue;
   visit(item,[...path,key]);
  }
 })(value,[]);
 return found;
}
function dirty(value,{skipIds=true}={}){
 return scan(value,{skipIds}).filter(item=>institutional.test(item.value)||clinical.test(item.value)||money.test(item.value)||real.test(item.value));
}
module.exports={institutional,clinical,money,real,scan,dirty};

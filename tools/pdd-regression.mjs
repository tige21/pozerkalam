import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const failed=[];
let count=0;

function run(engine,script,...args){
  const label=[engine,script,...args].join(' ');
  const env={...process.env,ENGINE:engine,QUICK:''};
  if(engine==='webkit'&&env.PW_WEBKIT_DIR)env.PW_DIR=env.PW_WEBKIT_DIR;
  console.log('\n▶ '+label);
  count++;
  const result=spawnSync(process.execPath,['tools/'+script+'.mjs',...args],{cwd,env,stdio:'inherit'});
  if(result.status!==0){
    failed.push(label);
    console.error('✗ '+label,result.error?.message||result.signal||result.status);
  }
}

for(const script of ['gherkin-check','pdd-series','pdd-coasting-test','gherkin-run','unit-check','menu-check',
  'pdd-studio-check','pdd-check','premium-funnel-check'])run('chromium',script);

for(const engine of ['chromium','webkit']){
  for(const name of ['top100','trial','frame','round','cone','boundary','learning','series','decisions','metrics']){
    run(engine,'pdd-'+name+'-check');
  }
}
run('chromium','pdd-purchase-check');
run('chromium','pdd-purchase-check','--sandbox');

console.log('\nПройдено проверок ПДД · '+(count-failed.length)+' из '+count);
if(failed.length){
  console.error('Не прошли\n'+failed.join('\n'));
  process.exitCode=1;
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
const {overlappingCodes,reopenSelections}=await import(new URL('./reception-selection.ts',import.meta.url).href) as
  typeof import('./reception-selection');

test('reopening a saved composition retains its exact selection, price, order and change flag',()=>{
  const source=randomUUID();
  const price={revision:randomUUID(),amount:'10.2500',currency:'SYN',source:'BRANCH',rate:'SYN'};
  const first={configurationRevision:randomUUID(),code:'FIRST',name:'First',compositionRevision:source,
    compositionCode:'PAIR',compositionName:'Synthetic pair',price,configurationChanged:true};
  const second={...first,configurationRevision:randomUUID(),code:'SECOND',name:'Second',configurationChanged:false};
  const third={configurationRevision:randomUUID(),code:'THIRD',name:'Third'};
  const result=reopenSelections([first,second,third]);
  assert.deepEqual(result.map(item=>item.configurationRevision),[source,third.configurationRevision]);
  assert.deepEqual(result[0].componentCodes,['FIRST','SECOND']);
  assert.equal(result[0].price?.amount,'10.2500');
  assert.equal(result[0].configurationChanged,true);
});

test('overlap messages identify shared components without reordering or removing selections',()=>{
  const selections=[
    {configurationRevision:randomUUID(),code:'TEST',name:'Synthetic test'},
    {configurationRevision:randomUUID(),code:'PACKAGE',name:'Synthetic package',componentCodes:['TEST','OTHER']},
    {configurationRevision:randomUUID(),code:'PROFILE',name:'Synthetic profile',componentCodes:['TEST','OTHER']},
  ];
  assert.deepEqual(overlappingCodes(selections),['TEST','OTHER']);
  assert.equal(selections.length,3);
});

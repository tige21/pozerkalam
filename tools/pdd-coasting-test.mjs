import test from 'node:test';
import assert from 'node:assert/strict';
import {coastingDelta} from './pdd-coasting.mjs';

test('Одинаковое число заездов не скрывает подмену билета',()=>{
  const delta=coastingDelta({'32/8':['gas','brake']},{'12/15':['gas','brake']});
  assert.deepEqual(delta.added,['12/15 · газ','12/15 · тормоз']);
  assert.deepEqual(delta.removed,['32/8 · газ','32/8 · тормоз']);
});

test('Каждая педаль проверяется отдельно',()=>{
  const delta=coastingDelta({'32/8':['gas']},{'32/8':['brake','gas']});
  assert.deepEqual(delta.added,['32/8 · тормоз']);
  assert.deepEqual(delta.removed,[]);
});

test('Исправленные случаи видны и могут быть исключены из списка',()=>{
  assert.deepEqual(coastingDelta({'32/8':['gas']},{}),{added:[],removed:['32/8 · газ']});
  assert.deepEqual(coastingDelta({},{}),{added:[],removed:[]});
});

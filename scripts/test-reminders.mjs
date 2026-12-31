import assert from 'node:assert/strict';
import test from 'node:test';
import {planAlarms, surface} from '../src/reminderPlan.ts';

const memo = {id:'A', title:'示例', lines:[], reminderAt:500};
const plan = (list, disabled = new Set(), scope = 'home') => planAlarms(list, scope, 100, disabled, card=>card.title);

test('ignore old, invalid and deleted reminders, keep title-only cards', () => {
  assert.equal(plan([memo, {...memo, reminderAt:99}, {...memo, reminderAt:NaN}, {...memo, deletedAt:12}]).length,1);
});
test('complete only after all non-empty tasks are done', () => {
  const done = {text:'a',done:true};
  assert.equal(plan([{...memo,lines:[done,{text:' ',done:false}]}]).length,0);
  assert.equal(plan([{...memo,lines:[done,{text:'b',done:false}]}]).length,1);
});
test('closing an occurrence leaves the card intact, other alarms remain', () => {
  const disabled = new Set([plan([memo])[0].key]);
  assert.deepEqual(plan([{...memo,title:'新标题'}, {...memo,id:'B'}], disabled).map(x=>x.id),['B']);
  assert.equal(memo.reminderAt,500);
  assert.equal(plan([{...memo,reminderAt:600}], disabled).length,1);
  assert.equal(plan([memo], disabled, 'work').length,1);
});
test('next deadline first; simultaneous items stable', () => {
  assert.deepEqual(plan([{...memo,id:'B'},memo,{...memo,id:'C',reminderAt:333}]).map(x=>x.id),['C','A','B']);
});
test('only visible, foreground, expanded workspace uses the bar', () => {
  assert.equal(surface(true,true,false,false),'bar');
  for (const flags of [[false,true,false,false],[true,true,true,false],[true,false,false,false],[true,true,false,true]]) {
    assert.equal(surface(...flags),'popup');
  }
});

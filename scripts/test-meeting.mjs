import test from "node:test";
import assert from "node:assert/strict";
import {suggestions,selectedTasks,parseInstant,recordingLocalTime} from "../src/meetingTasks.ts";
const dueAt="2027-01-02T15:00:00+08:00", due=Date.parse(dueAt);
const task={title:"发送报价",owner:"小王",timeType:"deadline",dueAt,evidence:"小王明天下午三点前发送报价"};
const get=(tasks=[task],now=0)=>suggestions({tasks},task.evidence,now).rows;
test("suggestions never auto-approve",()=>{
  assert.throws(()=>selectedTasks(get(),0));
  assert.equal(selectedTasks([{...get()[0],checked:true}],0).length,1);
});
test("deadline/event/explicit lead and zone",()=>{
  for(const [timeType,lead] of [["deadline",30],["event",10],["reminder",0]])
    assert.equal(get([{...task,timeType}])[0].reminderAt,due-lead*60000);
  assert.equal(parseInstant(recordingLocalTime(due)),due);
});
test("unclear, invalid and elapsed times",()=>{
  assert.equal(get([task],due-1000)[0].reminderAt,undefined);
  assert.equal(suggestions({tasks:[{...task,evidence:"下周"}]},"下周",0).rows[0].reminderAt,undefined);
  for(const invalid of ["2027-02-29T10:00:00Z","2027-02-02T25:00Z","2027-02-03T10:00",null])
    assert.equal(parseInstant(invalid),undefined);
  assert.throws(()=>selectedTasks([{...get()[0],checked:true}],due));
});
test("duplicate, unsupported, ungrounded or broken suggestions",()=>{
  assert.equal(get([task,task,null,{...task,evidence:"并不存在"}]).length,1);
  assert.equal(suggestions({unstructured:true,tasks:[task]},task.evidence,0).rows.length,0);
  const row={...get()[0],checked:true};
  assert.throws(()=>selectedTasks([row,row],0));
  assert.throws(()=>selectedTasks([{...row,title:" "}],0));
});

import { useRef, useState } from "react";
import { cardStorageKey, createMeetingCards, existingTaskKeys, useLocalCards } from "./cardStore";
import { ReminderCalendar } from "./ReminderCalendar";
import type { SavedRecording } from "./recordings";
import { suggestions, type Draft } from "./meetingTasks";
import "./meetingReview.css";

const date = new Intl.DateTimeFormat("zh-CN",{year:"numeric",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});

export function MeetingReview({item,name,folder,busy}: {item:SavedRecording;name:string;folder:string;busy:boolean}) {
  const meeting = item.meeting!;
  const key = cardStorageKey(folder);
  const { cards } = useLocalCards(key);
  const known = existingTaskKeys(cards,item.id);
  const initial = () => suggestions(meeting,item.transcript || item.liveCaptions?.map(x=>x.text).join("\n") || "",Date.now());
  const [proposal,setProposal] = useState(initial);
  const [calendar,setCalendar] = useState<string>();
  const [open,setOpen] = useState(true);
  const [message,setMessage] = useState("");
  const [saving,setSaving] = useState(false);
  const lock = useRef(false);
  const rows = proposal.rows.filter(row=>!known.has(row.key));
  const count = rows.filter(row=>row.checked).length;
  const patch = (id:string, changes:Partial<Draft>) => {
    setMessage("");
    setProposal(p=>({...p,rows:p.rows.map(r=>r.key===id ? {...r,...changes} : r)}));
  };
  const confirm = async () => {
    if (lock.current || busy) return;
    lock.current = true;
    setSaving(true);
    try {
      const added = await createMeetingCards(key,item.id,name,rows);
      setMessage("已创建 "+added+" 条便签"+(added<count ? "，跳过重复项 "+(count-added)+" 条" : ""));
      if (added===count && count===rows.length) setOpen(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally { lock.current=false; setSaving(false); }
  };
  const usage = [["输入",meeting.input],["输出",meeting.output],["合计",meeting.total]]
    .filter(([,n])=>typeof n==="number").map(([label,n])=>String(label)+" "+n);
  return <section className="meeting-review">
    <header><strong>待办审核 · {rows.length}</strong>
      <button type="button" disabled={busy || saving} onClick={()=>{
        setCalendar(undefined); setProposal(initial()); setMessage(""); setOpen(!open);
      }}>{open ? "取消审核" : "查看与补充"}</button>
    </header>
    {!!usage.length && <small>本次 Token · {usage.join(" / ")}</small>}
    {open && <fieldset disabled={busy || saving}>
      <small>{meeting.unstructured ? "未能解析待办，请对照纪要手动补充。" :
        rows.length ? "勾选属于你的任务，核对时间。确认后才创建便签和提醒。" :
        known.size ? "已创建的待办不会重复列出。" : "未识别到明确待办，可手动补充。"}</small>
      {proposal.skipped>0 && <small>已过滤 {proposal.skipped} 条重复或无法核对原文的建议。</small>}
      {meeting.truncated && <small>仅展示前 60 条建议，请核对原文。</small>}
      {rows.map((r,i)=><div className="meeting-task" key={r.key}>
        <label><input type="checkbox" checked={r.checked} aria-label={"选择任务 "+(i+1)}
          onChange={e=>patch(r.key,{checked:e.target.checked})}/>
          <textarea aria-label="待办内容" rows={2} maxLength={200} placeholder="补充待办" value={r.title}
            onChange={e=>patch(r.key,{title:e.target.value})}/></label>
        <label>负责人<input type="text" aria-label="负责人" maxLength={80} value={r.owner} placeholder="未指定"
          onChange={e=>patch(r.key,{owner:e.target.value})}/></label>
        {r.evidence && <blockquote>“{r.evidence}”</blockquote>}
        {r.dueAt!=null && <small>{r.type==="deadline"?"截止":r.type==="event"?"开始":"指定提醒"} · {date.format(r.dueAt)}</small>}
        <div className="meeting-time">
          <button type="button" onClick={()=>setCalendar(r.key)}>{r.reminderAt ? "提醒 · "+date.format(r.reminderAt) : "无提醒 · 设置"}</button>
          {r.reminderAt && <button type="button" onClick={()=>patch(r.key,{reminderAt:undefined})}>清除</button>}
          {!r.evidence && <button type="button" onClick={()=>setProposal(p=>({...p,rows:p.rows.filter(x=>x.key!==r.key)}))}>移除</button>}
        </div>
        {calendar===r.key && <ReminderCalendar timestamp={r.reminderAt} close={()=>setCalendar(undefined)}
          save={reminderAt=>{patch(r.key,{reminderAt});setCalendar(undefined);}}/>}
      </div>)}
      <footer><button type="button" onClick={()=>{
        const manual = {key:crypto.randomUUID(),title:"",owner:"",evidence:"",checked:true};
        setMessage("");setProposal(p=>({...p,rows:[...p.rows,manual]}));
      }}>＋ 补充</button>
      <button className="meeting-confirm" type="button" disabled={!count || saving} onClick={()=>void confirm()}>
        {saving?"保存中…":"确认创建 "+count+" 条便签"}</button></footer>
    </fieldset>}
    {message && <div role="status">{message}</div>}
  </section>;
}

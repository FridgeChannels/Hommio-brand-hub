import workspaceTime from "../lib/workspace-time.cjs";
import type {FactEvent} from "../hommio/dashboard-facts.js";

export const tools = {
  shopping:"Shopping list opens", added:"Items added", completed:"Items checked off",
  quikr:"Quikr opens", community:"Community opens", survey:"Survey opens"
};
export interface ResponseRow {
  id:string; submission_id:string|null; sn:string; created_at:string; survey_id:string; question_id:string;
  answer:string|null; selected_options:string[]|null;
  hommio_survey:{title:string}; hommio_survey_question:{prompt:string;question_type:string;options:string[]|null};
}
export function amazonActivity(rows:ResponseRow[]|null,events:FactEvent[],days:string[],previewCards:ReadonlySet<string>=new Set()) {
  const submissions=new Set<string>();
  const counts=new Map<string,number>();
  const groups=new Map<string,{label:string;kind:string;total:number;counts:Map<string,number>}>();
  for(const row of rows??[]) {
    if (previewCards.has(row.sn) || /^(sample-|QTEST-|PREVIEW-)/i.test(row.sn)) continue;
    const day=workspaceTime.day(row.created_at);
    const id=JSON.stringify([row.survey_id,row.sn,row.submission_id || row.created_at]);
    if (!submissions.has(id)) {
      submissions.add(id);
      counts.set(day,(counts.get(day)??0)+1);
    }
    const q=row.hommio_survey_question;
    const group=groups.get(row.question_id)??{
      label:row.hommio_survey.title+" · "+q.prompt,
      kind:q.question_type==="rating"?"rating":"choice",total:0,
      counts:new Map<string,number>((q.options??[]).map(o=>[o,0]))
    };
    group.total++;
    // Raw free text may contain contact details and belongs only in survey results.
    const values=q.question_type==="text_input"?["Text responses"]:row.selected_options??(row.answer?[row.answer]:[]);
    for(const answer of values)group.counts.set(answer,(group.counts.get(answer)??0)+1);
    groups.set(row.question_id,group);
  }
  const questions=[...groups.values()].map(({counts,...q})=>({...q,answers:[...counts].map(([label,value])=>({label,value}))}));
  const usage=Object.entries(tools).map(([key,label])=>({label,value:events.filter(e=>
    e.channel==="amazon" && e.name==="tool_use" && e.properties.tool===key).length}));
  return {survey:{unavailable:rows===null,completed:submissions.size,series:rows===null?[]:days.map(date=>({date,value:counts.get(date)??0})),questions},tools:usage};
}

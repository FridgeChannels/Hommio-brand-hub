import ExcelJS from "exceljs";
import { wordingAt, type SurveyVersion, type Wording } from "../brand-console/survey-versions.js";

type Question = Wording & {question_type?: string; rating_scale?: number};
type Answer = {question_id: string; sn: string; answer?: string; selected_options?: string[];
  created_at: string; submission_id?: string; survey_revision?: number};
type ExportData = {
  survey: {title: string; starts_at: string; ends_at?: string; revision: number;
    wording_history?: SurveyVersion[]; hommio_survey_question: Question[]};
  answers: Answer[];
};

export async function surveyWorkbook({survey,answers}: ExportData, zone: string) {
  const clock = new Intl.DateTimeFormat("sv-SE", {timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const date = (value: string) => clock.format(new Date(value));
  const book = new ExcelJS.Workbook();
  const sheet = (name:string, headers:string[], widths:number[]) => {
    const tab = book.addWorksheet(name,{views:[{state:"frozen",ySplit:1}]});
    tab.columns = headers.map((header,i)=>({header,width:widths[i]??36,style:{alignment:{vertical:"top",wrapText:true}}}));
    const head=tab.getRow(1);
    head.height=32;
    head.font={bold:true,color:{argb:"FFFFFFFF"}};
    head.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF234538"}};
    return tab;
  };
  const questions = survey.hommio_survey_question;
  const overview=sheet("Overview",["Survey","Details"],[32,68]);
  const summary=sheet("Summary",["Version","Question","Answer","Count","Share of respondents","Average rating"],[16,48,36,14,24,20]);
  const responses=sheet("Responses",["Submitted at ("+zone+")","Magnet SN","Version",...questions.map((q,i)=>'Q'+(i+1)+' · '+q.prompt)],[34,28,18]);
  const submissions=new Map<string,{first:Answer; values:Map<string,string[]>}>();
  for(const row of answers){
    if(row.sn.startsWith("sample-"))continue;
    const key=JSON.stringify([row.sn,row.submission_id??row.created_at]);
    const entry=submissions.get(key)??{first:row,values:new Map<string,string[]>()};
    entry.values.set(row.question_id,row.selected_options??[row.answer??""]);
    submissions.set(key,entry);
  }
  overview.addRows([
    ["Name",survey.title],["Time zone",zone],["Starts",survey.starts_at?date(survey.starts_at):"Not set"],
    ["Ends",survey.ends_at?date(survey.ends_at):"No end date"],
    ["Submitting magnets",new Set([...submissions.values()].map(s=>s.first.sn)).size],
    ["Total submissions",submissions.size],["Scope","All recorded submissions, including repeats. Summary uses the wording at submission. Responses follow the current question order."],
  ]);
  const versions=new Map<string, Map<string,string[]>[]>();
  for(const {first,values} of submissions.values()){
    const label=first.survey_revision==null?"Legacy":String(first.survey_revision);
    const group=versions.get(label)??[];
    group.push(values);
    versions.set(label,group);
    responses.addRow([date(first.created_at),first.sn,label,...questions.map(q=>values.get(q.id)?.join("; ")??null)]);
  }
  for(const [label,entries] of versions){
    const snapshot=wordingAt(survey.wording_history,label==="Legacy"?null:Number(label));
    overview.addRow(["Version "+label,snapshot?.title??survey.title]);
    for(const [i,q] of questions.entries()){
      const question=snapshot?.questions.find(item=>item.id===q.id)??q;
      const options=q.question_type==="rating"?Array.from({length:q.rating_scale??5},(_,j)=>String(j+1)):question.options;
      const counts=new Map((options??[]).map(value=>[value,0]));
      let answered=0,score=0;
      for(const entry of entries){
        const choices=entry.get(q.id);
        if(!choices?.length)continue;
        answered++;
        for(const choice of new Set(choices))counts.set(choice,(counts.get(choice)??0)+1);
        if(q.question_type==="rating")score+=Number(choices[0]);
      }
      if(!counts.size)counts.set("",0);
      for(const [choice,count] of counts)summary.addRow([label,'Q'+(i+1)+' · '+question.prompt,choice,count,
        answered?count/answered:null,answered&&q.question_type==="rating"?score/answered:null]);
    }
  }
  summary.getColumn(5).numFmt="0.0%";
  summary.getColumn(6).numFmt="0.00";
  for(const tab of [summary,responses])tab.autoFilter={from:{row:1,column:1},to:{row:tab.rowCount,column:tab.columnCount}};
  return book.xlsx.writeBuffer();
}

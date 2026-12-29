import {it,expect} from 'vitest'
import {trackedQuikrJumps,type FactEvent} from '../../src/hommio/dashboard-facts.js'
import {amazonActivity} from '../../src/services/amazon-activity.js'
const at='2026-12-29T06:00:00.000Z'
const search:FactEvent={sn:'a',channel:'amazon',name:'quikr_search',id:'q',occurredAt:at,properties:{result_ids:['x']}}
const click={...search,name:'quikr_open',id:'c',properties:{search_id:'q',candidate_id:'x'}}
it('counts each Amazon search once and requires the same card, result and channel',()=>{
 const miss={...search,id:'m',properties:{result_ids:[]}}
 expect(trackedQuikrJumps([search,miss,click,click],'amazon')).toEqual({numerator:1,denominator:2})
 expect(trackedQuikrJumps([search,{...click,sn:'b'},{...click,channel:'dtc'},{...click,properties:{...click.properties,candidate_id:'z'}}],'amazon')?.numerator).toBe(0)
 expect(trackedQuikrJumps([search,click])).toBeUndefined()
})
it('counts submissions once, groups multiple selections and excludes preview answers',()=>{
 const row={id:'r',submission_id:'s',sn:'a',created_at:at,survey_id:'f',question_id:'a',answer:'Yes',selected_options:null,hommio_survey:{title:'Poll'},hommio_survey_question:{prompt:'First',question_type:'single_choice',options:['Yes','No']}}
 const data=amazonActivity([row,{...row,id:'s2',question_id:'b',selected_options:['A','B'],answer:null},{...row,sn:'QTEST-1',submission_id:'p'}],[],[at.slice(0,10)])
 expect(data.survey.completed).toBe(1)
 expect(data.survey.questions[1]?.answers).toContainEqual({label:'A',value:1})
 expect(data.survey.series[0]?.value).toBe(1)
})
it('marks survey outages without losing independent tool counts',()=>{
 const data=amazonActivity(null,[{...search,name:'tool_use',properties:{tool:'community'}}],[])
 expect(data.survey.unavailable).toBe(true)
 expect(data.tools).toContainEqual({label:'Community opens',value:1})
})
it('excludes registered previews without a prefix and never discloses free text',()=>{
 const row={id:'r',submission_id:'s',sn:'a',created_at:at,survey_id:'f',question_id:'q',answer:'private answer',selected_options:null,hommio_survey:{title:'Poll'},hommio_survey_question:{prompt:'Why?',question_type:'text_input',options:[]}}
 const data=amazonActivity([row,{...row,sn:'previewTest'}],[],[at.slice(0,10)],new Set(['previewTest']))
 expect(data.survey.completed).toBe(1)
 expect(JSON.stringify(data)).not.toContain('private answer')
})

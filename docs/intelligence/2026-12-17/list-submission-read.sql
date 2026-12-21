-- 候选服务查询内核。submission_observation 为可信适配层对单次提交生成的一行输入，字段及构造依据见 list-submission.md。
select case
  when envelope_matches is false then 'key_conflict'
  when envelope_matches is not true then 'unknown'
  when op_committed is true and terminal in ('unchanged','conflict') then 'reconcile'
  when op_committed is true or terminal = 'applied' then 'applied'
  when terminal in ('unchanged','conflict') then terminal
  else 'unknown'
end as list_status,
case
  when envelope_matches is not true or archive_ok is not true or source_state = 'deleted' then 'unavailable'
  when source_state = 'ready' and source_verified is true then 'ready'
  when source_state in ('pending','failed') then source_state
  else 'unconfirmed'
end as archive_status
from submission_observation
where access_ok is true;

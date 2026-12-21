begin;
do $$ begin
 if not exists(select from hi.survey_answer_source where customer_id=9017 and channel='dtc' and response_id='c49d8e88-3224-44a8-85b2-f3afa7d27b7a') then raise exception 'Local declared survey test missing';end if;
 perform cron.schedule('hommio-p0a-demo-survey-declarations','10 seconds','select hi.publish_survey_declarations(50)');
end $$;
commit;

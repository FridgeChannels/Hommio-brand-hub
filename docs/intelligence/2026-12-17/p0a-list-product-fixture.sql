insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
select s.customer_id,s.channel,s.scope_id,'attribute','shopping.match',code,1,'product','string',array['analysis'],'{}',
 extensions.digest('brand-reviewed-shopping-match/v1/'||code,'sha256'),'{"environment":"demo"}',statement_timestamp(),'Exact reviewed shopping-list label for this store and catalog revision'
from hi.scope s cross join unnest(array['product_name','ingredient_need']) code where s.customer_id=9017 and s.channel='dtc'
and s.scope_kind='store' and s.store_ref='hommio-p0a-demo.myshopify.com' and s.state='active' on conflict do nothing;

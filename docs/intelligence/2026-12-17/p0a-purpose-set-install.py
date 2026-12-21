"""Install only these candidate functions, atomically, on the named local Supabase container."""
from pathlib import Path
import re
import subprocess

here=Path(__file__).resolve().parent
functions=[
    ('p0a-commerce-purpose.sql','hi.commerce_permission_at'),
    ('p0a-survey-declaration.sql','hi.continuous_analysis_permission'),
    ('p0a-list-submit.sql','public.hommio_manual_list_submit'),
    ('p0a-list-batch.sql','hi.apply_list_batch'),
    ('p0a-list-checkpoint.sql','hi.list_checkpoint'),
    ('p0a-list-feature.sql','hi.publish_list_checkpoint_count'),
    ('p0a-list-live.sql','hi.list_analysis_permission'),
    ('p0a-list-live.sql','hi.valid_list_feature'),
    ('p0a-list-live.sql','hi.refresh_list_count'),
    ('p0a-list-live.sql','public.hommio_list_evidence'),
    ('p0a-list-demand-at.sql','public.hommio_list_demand_at'),
    ('p0a-recipe-list-report.sql','public.hommio_demo_recipe_list_report'),
]
sql=(here/'p0a-purpose-set.sql').read_text().rsplit('commit;',1)[0]
for file,name in functions:
    # Updating an existing installation preserves function ownership and its explicit grants.
    sql+=f"\ndo $$ begin if to_regproc('{name}') is null then raise exception 'Missing prerequisite {name}'; end if; end $$;\n"
    matches=re.findall(r'create or replace function '+re.escape(name)+r'\(.*?\$\$;', (here/file).read_text(),re.I|re.S)
    if len(matches)!=1:raise ValueError('Expected one definition in '+file+': '+name)
    sql+='\n'+matches[0]+'\n'
subprocess.run(['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec','-i','supabase_db_h02t-handson',
                'psql','-U','supabase_admin','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1'],input=sql+'commit;\n',text=True,check=True)

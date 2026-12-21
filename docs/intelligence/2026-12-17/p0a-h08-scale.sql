-- psql -v rows=... . Synthetic engineering corpus. Session-local objects only.
-- Each document is a distinct object in this experiment. Multiple chunks are tested separately.
\if :{?ef}
\else
\set ef 100
\endif
\if :{?partitioned}
\else
\set partitioned false
\endif
begin;
set local statement_timeout='25min';
set local maintenance_work_mem='256MB';
set local work_mem='24MB';
set local max_parallel_maintenance_workers=0;
set local jit=off;
select setseed(.817);
\if :partitioned
create temp table corpus(id int,shop int,visible boolean,in_stock boolean,vec public.vector(300)) partition by hash(id);
do $$ begin
 for part in 0..15 loop
  execute format('create temp table corpus_p%s partition of corpus for values with (modulus 16,remainder %s)',part,part);
 end loop;
end $$;
insert into corpus
\else
create temp table corpus as
\endif
select n id, case when n%200=0 then 2 when n%11=0 then 3 else 1 end shop,
 n%19<>0 visible, case when n%29=0 then null else n%13<>0 end in_stock,
 (array(select random()::real from generate_series(1,300) d where n>0))::public.vector(300) vec
from generate_series(1,:rows) n;
do $$ begin
 if (select count(distinct vec::text) from (select vec from corpus limit 24) s)<>24 then raise exception 'Constant corpus'; end if;
end $$;
create temp table build_info as select clock_timestamp() started;
create index h08_corpus_ann on corpus using hnsw(vec public.vector_cosine_ops) with(m=12,ef_construction=48);
alter table build_info add column build_ms numeric;
update build_info set build_ms=round(extract(epoch from clock_timestamp()-started)*1000,2);
create index h08_corpus_shop on corpus(shop) where visible and in_stock is true;
analyze corpus;
create temp table score(stratum int, probe int, eligible int, exact_ids int[],ann_ids int[], exact_ms numeric,ann_ms numeric,ann_index boolean);
set local hnsw.iterative_scan=strict_order;
set local hnsw.ef_search=:ef;
do $bench$
declare
 k int; seed int; q public.vector(300); e int[]; a int[]; card int; started timestamptz;
 e_ms numeric; a_ms numeric; plan json; ann_stmt text; exact_stmt text;
begin
 foreach k in array array[1,2,4] loop
  select count(*) into card from corpus where shop=k and visible and in_stock is true;
  -- Deliberately score the same query on the same frozen set; index scan retains the hard filters.
  exact_stmt:='with allowed as materialized (select id,vec from corpus where shop=$1 and visible and in_stock is true)
    select array(select id from allowed order by vec <=> $2,id limit 10)';
  ann_stmt:='select array(select id from corpus where shop=$1 and visible and in_stock is true order by vec <=> $2 limit 10)';
  for seed in 1..12 loop
   select vec into strict q from corpus where id=seed*2;
   perform set_config('enable_seqscan','on',true);
   perform set_config('enable_sort','on',true);
   started:=clock_timestamp(); execute exact_stmt into e using k,q;
   e_ms:=extract(epoch from clock_timestamp()-started)*1000;
   -- A selective B-tree can win legitimately; exclude it from this ANN-only measurement.
   -- +0 keeps the store predicate in SQL but prevents using the numeric shop equality index.
   ann_stmt:=replace(ann_stmt,'shop=$1','shop+0=$1');
   perform set_config('enable_seqscan','off',true);
   perform set_config('enable_sort','off',true);
   started:=clock_timestamp(); execute ann_stmt into a using k,q;
   a_ms:=extract(epoch from clock_timestamp()-started)*1000;
   execute 'explain (format json) '||ann_stmt into plan using k,q;
   if exists(select from unnest(a) id left join corpus c using(id)
      where c.id is null or c.shop<>k or not c.visible or c.in_stock is not true) then raise exception 'Ineligible result'; end if;
   insert into score values(k,seed,card,e,a,e_ms,a_ms,exists(select from jsonb_path_query(plan::jsonb,'$.**."Index Name"') n
    where n#>>'{}'='h08_corpus_ann' or n#>>'{}' in (select child.relname from pg_inherits join pg_class child on child.oid=inhrelid where inhparent='h08_corpus_ann'::regclass)));
  end loop;
 end loop;
 if exists(select from score where not ann_index) then raise exception 'ANN plan missing HNSW index'; end if;
end $bench$;
select jsonb_build_object('rows',(select count(*) from corpus),'dimensions',300,'buildMs',(select build_ms from build_info),
 'indexBytes',pg_relation_size('h08_corpus_ann')+coalesce((select sum(pg_relation_size(inhrelid)) from pg_inherits where inhparent='h08_corpus_ann'::regclass),0),'scope','synthetic-index-test','hnswEfSearch',:ef,'hashPartitions',case when :'partitioned'::boolean then 16 else 1 end,'probes',12,'strata',jsonb_agg(to_jsonb(summary) order by shop))
from (select stratum shop,max(eligible) eligible,bool_and(ann_index) actual_hnsw,
 round(avg((select count(*) from unnest(ann_ids) id where id=any(exact_ids))::numeric/nullif(cardinality(exact_ids),0)),4) recall_at_10,
 count(*) filter(where cardinality(ann_ids)<cardinality(exact_ids)) short_pages,
 percentile_cont(array[.5,.95,.99]) within group(order by exact_ms) exact_p50_p95_p99_ms,
 percentile_cont(array[.5,.95,.99]) within group(order by ann_ms) ann_p50_p95_p99_ms
 from score group by stratum) summary;
rollback;

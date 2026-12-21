-- H02a 后置设计。只在已核缺件分支和独立授权环境有安装语义。
-- 前置：public.hommio_product.source_scope_id uuid 可空、hi.scope 的四列唯一键可用。
-- scope_id 可指向店或市场，单独三列 FK 无法限制来源必须为店。
begin;
alter table public.hommio_product
  add column source_scope_kind text not null default 'store'
  check(source_scope_kind='store');
alter table public.hommio_product
  add constraint hi_product_store_scope
  foreign key(customer_id,channel,source_scope_id,source_scope_kind)
  references hi.scope(customer_id,channel,scope_id,scope_kind) not valid;
commit;
-- 分开安排。先核真实来源，未知保留 source_scope_id NULL；按已验证数量、批次及锁预算放行。
alter table public.hommio_product validate constraint hi_product_store_scope;

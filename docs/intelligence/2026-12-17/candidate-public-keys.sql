-- H02 静态设计。实际数据与锁、索引有效性、同名异义对象均须先在 H02-T 核对。
-- 只适用于 physical-catalog.json、banner-publication-catalog.json 中已核验的缺件分支；不是可直接执行的迁移。
-- 每个 CREATE INDEX CONCURRENTLY 独立于事务块。已有有效等价键可复用。
alter table public.hommio_product add column source_scope_id uuid;
create unique index concurrently hi_product_owner
  on public.hommio_product(id,customer_id,channel,source_scope_id);
create unique index concurrently hi_event_owner
  on public.hommio_event(id,customer_id,channel);
-- 此时仍保留商品原 UNIQUE(customer_id,channel,external_id) 和现有 upsert。
-- 待私有 scope 存在，再加公共表到 scope 的 NOT VALID FK，并分批核来源/验证。
-- 上一步和全表退出/回滚顺序见 physical-release.md。

-- H02-S。banner-publication-catalog.json 的目标库目前缺少此键。
-- 本地有 hommio_campaign_audience_scope 时复用；按列和索引有效性核对，不能只比名称。
create unique index concurrently hi_campaign_owner
  on public.hommio_campaign(id,customer_id,channel);

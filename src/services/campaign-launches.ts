import { getSupabase } from "../clients/supabase.client.js";
import { publishingStatus } from "../api/campaign-publishing.js";
import { requestTokiRuleSync } from "../integrations/toki-activity-delivery.js";

const formats = [
  { table:"hommio_campaign", field:"status", scheduled:"published" },
  { table:"hommio_survey", field:"lifecycle_state", scheduled:"scheduled" },
] as const;

export async function scheduledCounts(customerId: number) {
  const [banners,surveys] = await Promise.all(formats.map(async ({table,field,scheduled})=>{
    const result = await getSupabase().from(table).select("id",{count:"exact",head:true})
      .eq("customer_id",customerId).eq("channel","dtc").eq(field,scheduled).gt("starts_at","now");
    if (result.error || result.count === null) throw new Error("Could not count scheduled campaigns.");
    return result.count;
  }));
  return {banners,surveys};
}

// Start windows are evaluated from timestamps. Review them ahead of time, without
// interrupting live campaigns or overriding an edit, withdrawal or reschedule.
export async function reviewScheduledLaunches(customerId?: number) {
  const until = new Date(Date.now()+60_000).toISOString();
  const byBrand = new Map<number,ReturnType<typeof publishingStatus>>();
  await Promise.all(formats.map(async ({table,field,scheduled})=>{
    const db = getSupabase();
    let read = db.from(table).select("customer_id,id,revision,starts_at").eq("channel","dtc")
      .eq(field,scheduled).gt("starts_at","now").lte("starts_at",until).order("starts_at");
    if (customerId !== undefined) read = read.eq("customer_id",customerId);
    const {data,error} = await read;
    if (error) throw error;
    await Promise.all((data??[]).map(async row=>{
      const brand = Number(row.customer_id);
      if (!byBrand.has(brand)) byBrand.set(brand,publishingStatus(brand));
      const status = await byBrand.get(brand);
      // Allow a transient check failure to recover before the last pass.
      if (status==="connected" || (status==="unknown" && Date.parse(row.starts_at)-Date.now()>25_000)) return;
      const result = await db.from(table).update({[field]:"paused"}).eq("channel","dtc")
        .eq("customer_id",brand).eq("id",row.id).eq("revision",row.revision)
        .eq(field,scheduled).eq("starts_at",row.starts_at).gt("starts_at","now").select("id");
      if (result.error) throw result.error;
      if (result.data?.length && table==="hommio_survey") requestTokiRuleSync(brand);
    }));
  }));
}

export function startCampaignLaunchChecks() {
  let checking=false;
  const tick=async()=>{
    if (checking) return;
    checking=true;
    try { await reviewScheduledLaunches(); }
    catch { console.warn("Campaign start checks unavailable. Retrying."); }
    finally { checking=false; }
  };
  const timer=setInterval(tick,15_000);
  timer.unref();
  void tick();
  return ()=>clearInterval(timer);
}

import { getSupabase } from "../clients/supabase.client.js";
import { campaignReader } from "./banner-source.js";

interface Job { banner:string; customer:number; source:string; rev:number; started:string }

// null is reserved for a confirmed archive. Network and parsing errors must never renew a check.
export async function checkSources(jobs:Job[], read:(job:Job)=>Promise<object|null>,
  record:(job:Job,source:object|null)=>Promise<void>, unknown?:(job:Job)=>Promise<void>) {
  for (const job of jobs) {
    try {
      await record(job,await read(job));
    } catch {
      await unknown?.(job).catch(()=>{});
      console.warn("[klaviyo-source] Check pending",job.customer,job.banner);
    }
  }
}

export async function verifyPublishedSources() {
  const db=getSupabase();
  const {data,error}=await db.rpc("hommio_check_banner_sources");
  if (error) throw error;
  const readers=new Map<number,ReturnType<typeof campaignReader>>();
  const persist = async (job:Job,source:object|null,archived:boolean)=>{
    const saved=await db.rpc("hommio_record_banner_check",{
      p_banner:job.banner,p_rev:job.rev,p_started:job.started,p_source:source,p_archived:archived,
    });
    if (saved.error) throw saved.error;
  };
  await checkSources(data??[], job=>{
    if (!readers.has(job.customer)) readers.set(job.customer,campaignReader(job.customer));
    return readers.get(job.customer)!.then(reader=>reader.sourceForCheck(job.source));
  },(job,source)=>persist(job,source,source===null),job=>persist(job,null,false));
}

import {syncNextTokiRule} from "../integrations/toki-activity-delivery.js";

let running=false;
let stopping=false;
async function tick() {
  if(running || stopping)return;
  running=true;
  try {
    for(let i=0;i<20 && !stopping;i++) {
      if(!await syncNextTokiRule())break;
    }
  } catch {
    console.warn("[toki] Rule reconciliation will retry");
  } finally {
    running=false;
  }
}
const timer=setInterval(()=>void tick(),10_000);
function stop() {
  stopping=true;
  clearInterval(timer);
}
process.once("SIGTERM",stop);
process.once("SIGINT",stop);
console.log("[toki] Rule reconciliation worker started");
void tick();

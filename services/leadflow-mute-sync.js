const DEFAULT_URL = "https://leadflow-topaz-eta.vercel.app/api/leadflow?action=hina-mutes-feed";

function createMuteSync({takeover, token, url=process.env.LEADFLOW_MUTES_URL||DEFAULT_URL, fetchImpl=fetch, intervalMs=15000, onReady=()=>{}}) {
  if(!token || token.length<32) throw Error("Missing LeadFlow gateway token");
  const endpoint=new URL(url);
  if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password||endpoint.hash||endpoint.searchParams.get("action")!=="hina-mutes-feed")throw Error("Invalid LeadFlow mutes URL");
  let timer, inFlight;
  async function pull() {
    if(inFlight)return inFlight;
    inFlight=(async()=>{
      const response=await fetchImpl(endpoint.href,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(8000),redirect:"error"});
      if(!response.ok)throw Error("Mute sync HTTP "+response.status);
      const data=await response.json();
      if(!Array.isArray(data.phones)||data.phones.length>10000)throw Error("Invalid mute feed");
      takeover.replaceSyncedPhones(data.phones);
      onReady();
      return data.phones.length;
    })();
    try{return await inFlight;}finally{inFlight=null;}
  }
  function start(){
    if(timer)return;
    timer=setInterval(()=>pull().catch(e=>console.warn("[LeadFlow mute sync]",e.message)),intervalMs);
    timer.unref?.();
  }
  function stop(){if(timer)clearInterval(timer);timer=null;}
  return {pull,start,stop};
}
module.exports={createMuteSync};

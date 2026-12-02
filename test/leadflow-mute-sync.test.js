const test=require("node:test");
const assert=require("node:assert/strict");
const {createMuteSync}=require("../services/leadflow-mute-sync");

test("mute feed only replaces local state after a valid response",async()=>{
 let phones=[],ready=0,fail=true;
 const takeover={replaceSyncedPhones:next=>{if(next.some(x=>!/^628\d{7,12}$/.test(x)))throw Error("Invalid phone");phones=next;}};
 const sync=createMuteSync({takeover,token:"x".repeat(32),onReady:()=>ready++,fetchImpl:async()=>{
  if(fail)throw Error("offline");
  return {ok:true,json:async()=>({phones:["628000000000"]})};
 }});
 await assert.rejects(sync.pull(),/offline/);
 assert.deepEqual(phones,[]);assert.equal(ready,0);
 fail=false;assert.equal(await sync.pull(),1);
 assert.deepEqual(phones,["628000000000"]);assert.equal(ready,1);
 sync.stop();
});

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const {once}=require('node:events');
const {createTakeover}=require('../services/human-takeover');
const {startLeadFlowGateway}=require('../services/leadflow-gateway');

test('authenticated mute switch blocks a phone even without a lead',async t=>{
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hina-gateway-'));
 const oldToken=process.env.LEADFLOW_GATEWAY_TOKEN,oldPort=process.env.LEADFLOW_GATEWAY_PORT,oldDir=process.env.LEADFLOW_DISPATCH_DIR;
 process.env.LEADFLOW_GATEWAY_TOKEN='x'.repeat(32);process.env.LEADFLOW_GATEWAY_PORT=String(port);process.env.LEADFLOW_DISPATCH_DIR=dir;
 t.after(()=>{if(oldToken===undefined)delete process.env.LEADFLOW_GATEWAY_TOKEN;else process.env.LEADFLOW_GATEWAY_TOKEN=oldToken;if(oldPort===undefined)delete process.env.LEADFLOW_GATEWAY_PORT;else process.env.LEADFLOW_GATEWAY_PORT=oldPort;if(oldDir===undefined)delete process.env.LEADFLOW_DISPATCH_DIR;else process.env.LEADFLOW_DISPATCH_DIR=oldDir;fs.rmSync(dir,{recursive:true,force:true});});
 const takeover=createTakeover(path.join(dir,'takeover.json'));
 const server=startLeadFlowGateway({takeover,getSocket:()=>null,isConnected:()=>false});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 await once(server,'listening');
 const request=async action=>{
  const r=await fetch('http://127.0.0.1:'+port+'/leadflow/mute',{method:'POST',headers:{Authorization:'Bearer '+'x'.repeat(32),'Content-Type':'application/json'},body:JSON.stringify({phone:'628000000000',action})});
  return {status:r.status,body:await r.json()};
 };
 assert.deepEqual(await request('on'),{status:200,body:{muted:true,connected:false}});
 assert.equal(await takeover.blocked({},'628000000000@s.whatsapp.net'),true);
 assert.deepEqual(await request('off'),{status:200,body:{muted:false,connected:false}});
 assert.equal(await takeover.blocked({},'628000000000@s.whatsapp.net'),false);
});

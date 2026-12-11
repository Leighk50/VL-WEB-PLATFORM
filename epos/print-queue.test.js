"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {enqueueTest,claimNext,complete}=require("./print-queue");
test("new jobs are queued with a server generated ID",async()=>{
 const pool={query:async(sql,args)=>{assert.match(sql,/INSERT INTO epos_print_jobs/);assert.equal(args[1],"venue");assert.equal(args[2],"device");return {rows:[{id:args[0],status:"queued"}]}}};
 const result=await enqueueTest(pool,{venue_id:"venue",id:"device"});assert.equal(result.status,"queued");
});
test("claim is atomic and uses skip locked",async()=>{
 const pool={connect:async()=>({query:async(sql)=>{if(sql.includes("SKIP LOCKED")){assert.match(sql,/status='queued'/);return {rows:[]}}return {rows:[]}},release(){}})};
 assert.equal(await claimNext(pool,{venue_id:"v",id:"d"}),null);
});
test("completion rejects invalid outcome before database write",async()=>{
 await assert.rejects(complete({query(){throw Error("not expected")}}, {id:"d"},{id:"abc",outcome:"printed"}),/invalid_acknowledgement/);
});

const jobId="11111111-2222-4333-8444-555555555555";
test("claim exposes the printer role for routing and is venue scoped",async()=>{
 const job={id:jobId,printerRole:"kitchen",jobType:"order",payload:{}};
 const calls=[];
 const pool={connect:async()=>({query:async(sql,args)=>{calls.push(sql);if(sql.includes("SKIP LOCKED")){assert.match(sql,/j\.printer_role AS "printerRole"/);assert.match(sql,/j\.venue_id=\$1/);assert.deepEqual(args,["v","d"]);return {rows:[job]}}return {rows:[]}},release(){calls.push("release")}})};
 assert.deepEqual(await claimNext(pool,{venue_id:"v",id:"d"}),job);
 assert.equal(calls[0],"BEGIN");assert.equal(calls[2],"COMMIT");assert.equal(calls[3],"release");
});
test("acknowledgement is scoped to venue, claimant and matching final outcome",async()=>{
 const pool={query:async(sql,args)=>{
  assert.match(sql,/claimed_by=\$2 AND venue_id=\$4/);
  assert.match(sql,/status='claimed' OR status=\$3/);
  assert.match(sql,/COALESCE\(completed_at,now\(\)\)/);
  assert.deepEqual(args,[jobId,"d","printed","v"]);
  return {rowCount:1,rows:[{id:jobId,status:"printed"}]};
 }};
 const master={id:"d",venue_id:"v"};
 assert.deepEqual(await complete(pool,master,{id:jobId,outcome:"printed"}),{id:jobId,status:"printed"});
 assert.deepEqual(await complete(pool,master,{id:jobId,outcome:"printed"}),{id:jobId,status:"printed"});
});
test("acknowledgement refuses malformed 36-character IDs and invalid status",async()=>{
 const pool={query(){throw Error("unexpected database call")}};
 for(const request of [{id:"-".repeat(36),outcome:"printed"},{id:jobId,outcome:"queued"}]){
  await assert.rejects(complete(pool,{id:"d",venue_id:"v"},request),/invalid_acknowledgement/);
 }
});
test("conflicting outcome or unauthorised job is rejected when update matches no rows",async()=>{
 const pool={query:async()=>({rowCount:0,rows:[]})};
 await assert.rejects(complete(pool,{id:"d",venue_id:"v"},{id:jobId,outcome:"review"}),/job_not_claimed_by_master/);
});
test("failed claim rolls back and releases connection",async()=>{
 const calls=[];
 const pool={connect:async()=>({query:async(sql)=>{calls.push(sql);if(sql.includes("SKIP LOCKED"))throw Error("db failure");return {rows:[]}},release(){calls.push("release")}})};
 await assert.rejects(claimNext(pool,{id:"d",venue_id:"v"}),/db failure/);
 assert.deepEqual([calls[0],...calls.slice(-2)],["BEGIN","ROLLBACK","release"]);
});

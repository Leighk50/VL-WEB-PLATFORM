"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validatedLines}=require("./shared-till");
const catalogue={wet:[{id:"wet-1",name:"Moretti",available:true,measures:{Pint:600,Half:320}}],food:[]};
test("prices always come from server catalogue, not till",()=>{
 assert.deepEqual(validatedLines(catalogue,[{productId:"wet-1",measure:"Pint",quantity:1,unitPricePence:1}]),[{productId:"wet-1",name:"Moretti · Pint",quantity:1,unitPricePence:600,servingOption:"standard",modifiers:[],instructions:""}]);
});
test("unavailable or unsupported measures are rejected",()=>{
 assert.throws(()=>validatedLines(catalogue,[{productId:"wet-1",measure:"Bottle",quantity:1}]),/Invalid measure/);
 assert.throws(()=>validatedLines(catalogue,[{productId:"wet-2",measure:"Pint",quantity:1}]),/unavailable/);
 assert.throws(()=>validatedLines(catalogue,[{productId:"wet-1",measure:"Pint",quantity:1,modifiers:["free tonic"]}]),/Modifiers not enabled/);
});

test("attaches a sent Quick Sale once without creating a new kitchen order",async()=>{
 const {attachQuickSale}=require("./shared-till");
 const {randomUUID}=require("node:crypto");
 const sessionId=randomUUID(),tabId=randomUUID(),requestId=randomUUID(),deviceId=randomUUID();
 const written=[];
 let stored,tableId=3;
 const client={
  async query(sql,values){
   if(sql.includes("FROM epos_sessions"))return {rowCount:1,rows:[{status:"open",venue_id:"VL",table_id:tableId}]};
   if(sql.includes("FROM epos_devices"))return {rowCount:1,rows:[{code:"TILL-01"}]};
   if(sql.includes("FROM epos_idempotency"))return {rowCount:stored&&values[1]===requestId?1:0,rows:stored&&values[1]===requestId?[{response:stored}]:[]};
   if(sql.includes("FROM epos_tabs"))return {rowCount:1};
   if(sql.startsWith("INSERT INTO epos_orders"))written.push(values[4]);
   if(sql.startsWith("INSERT INTO epos_order_lines"))assert.equal(values[7],"No ice");
   if(sql.startsWith("INSERT INTO epos_idempotency"))stored=JSON.parse(values[2]);
   return {};
  },
  release(){}
 };
 const pool={connect:async()=>client};
 const input={tableId:3,sessionId,tabId,requestId,lines:[{productId:"wet-1",measure:"Pint",quantity:1,price:600,note:"No ice"}]};
 const first=await attachQuickSale(pool,catalogue,input,{id:deviceId});
 tableId=4;
 const retry=await attachQuickSale(pool,catalogue,input,{id:deviceId});
 assert.deepEqual(first,retry);
 assert.deepEqual(written,["collected"]);
 await assert.rejects(attachQuickSale(pool,catalogue,{...input,requestId:randomUUID()},{id:deviceId}),/destination table has moved/);
});

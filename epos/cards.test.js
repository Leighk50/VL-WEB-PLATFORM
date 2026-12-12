"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {getBatch, lookupCard, normalizeCode, registerBatch} = require("./cards");
const id = "11111111-2222-4333-8444-555555555555";
const code = "VL-" + "A".repeat(24);
const other = "VL-" + "B".repeat(24);
const rows = [
 {kind:"charity",quantity:2,code,position:1},
 {kind:"charity",quantity:2,code:other,position:2}
];
const reader = rows => ({query:async(sql,args)=>{
 assert.match(sql,/b\.quantity/);
 assert.match(sql,/c\.venue_id=b\.venue_id/);
 assert.deepEqual(args,[id]);
 return {rows};
}});
test("valid batch preserves original public shape and position",async()=>{
 assert.deepEqual(await getBatch(reader(rows),id),[{kind:"charity",code},{kind:"charity",code:other}]);
});
test("incomplete or corrupt batches cannot be reprinted",async()=>{
 for(const bad of [[],rows.slice(0,1),[rows[0],{...rows[1],position:3}],[rows[0],{...rows[1],code}],[rows[0],{...rows[1],kind:"gift"}],[rows[0],{...rows[1],code:null}],[rows[0],{...rows[1],code:"bad"}],[rows[0],{...rows[1],quantity:3}]]){
  assert.deepEqual(await getBatch(reader(bad),id),[]);
 }
});
test("invalid inputs do not reach the database",async()=>{
 const db={query(){throw Error("unexpected query")},connect(){throw Error("unexpected connect")}};
 for(const bad of [null,[],{id:[id],kind:"gift",quantity:1},{id,kind:"invalid",quantity:1},{id,kind:"gift",quantity:101},{id,kind:"gift",quantity:"1"}]) assert.equal(await registerBatch(db,bad),null);
 assert.deepEqual(await getBatch(db,[id]),[]);
 assert.equal(await lookupCard(db,"venue",null),null);
 assert.equal(await lookupCard(db,"venue","invalid"),null);
 assert.equal(await lookupCard(db,null,code),null);
});
test("scanner input is normalized only to canonical card codes",()=>{
 assert.equal(normalizeCode(" "+code.toLowerCase()+" "),code);
 for(const input of [null,[code],"VL-123",code+"A"]) assert.equal(normalizeCode(input),null);
});
test("lookup is read-only and venue scoped",async()=>{
 const db={query:async(sql,args)=>{
  assert.match(sql,/^SELECT/);
  assert.match(sql,/c\.venue_id=\$1 AND c\.code=\$2/);
  assert.deepEqual(args,["venue",code]);
  return {rows:[{kind:"charity",code}]};
 }};
 assert.deepEqual(await lookupCard(db,"venue",code),{kind:"charity",code});
});
function fakePool({existing=false,readRows=rows,fail=false}={}){
 const calls=[];
 let generated;
 const db={query:async(sql,args)=>{
  if(sql.startsWith("INSERT INTO epos_card_batches")){
   calls.push("batch");
   return existing?{rowCount:0,rows:[]}:{rowCount:1,rows:[{venue_id:"venue"}]};
  }
  if(sql.startsWith("INSERT INTO epos_cards")){
   calls.push("cards");
   if(fail)throw Error("insert failed");
   generated=args[2];
   assert.equal(new Set(generated).size,generated.length);
   assert.ok(generated.every(c=>normalizeCode(c)===c));
   return {rowCount:generated.length};
  }
  if(sql.startsWith("SELECT")){
   calls.push("select");
   return {rows:generated?generated.map((c,i)=>({kind:"charity",quantity:generated.length,code:c,position:i+1})):readRows};
  }
  calls.push(sql);
  return {};
 },release(){calls.push("release")}};
 return {pool:{connect:async()=>db},calls};
}
test("new batch registers unique random codes in one transaction",async()=>{
 const {pool,calls}=fakePool();
 const result=await registerBatch(pool,{id,kind:"charity",quantity:2});
 assert.equal(result.length,2);
 assert.deepEqual(calls,["BEGIN","batch","cards","select","COMMIT","release"]);
});
test("retry returns original codes without inserting new cards",async()=>{
 const {pool,calls}=fakePool({existing:true});
 assert.deepEqual(await registerBatch(pool,{id,kind:"charity",quantity:2}),[{kind:"charity",code},{kind:"charity",code:other}]);
 assert.deepEqual(calls,["BEGIN","batch","select","COMMIT","release"]);
});
test("conflicting retry or incomplete existing batch rolls back",async()=>{
 for(const readRows of [rows,rows.slice(0,1)]){
  const {pool,calls}=fakePool({existing:true,readRows});
  assert.equal(await registerBatch(pool,{id,kind:"gift",quantity:2}),null);
  assert.deepEqual(calls,["BEGIN","batch","select","ROLLBACK","release"]);
 }
});
test("failed insert rolls back and releases the connection",async()=>{
 const {pool,calls}=fakePool({fail:true});
 await assert.rejects(registerBatch(pool,{id,kind:"charity",quantity:2}),/insert failed/);
 assert.deepEqual(calls,["BEGIN","batch","cards","ROLLBACK","release"]);
});

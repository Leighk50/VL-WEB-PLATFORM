"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {pinDigest,validPermissions,authorise,login}=require("./staff-auth");
const secret="x".repeat(32),device={id:"device",venue_id:"venue"};
test("PINs are four digits including leading zeros, keyed and venue scoped",()=>{
 assert.equal(pinDigest(secret,"venue","0123").length,64);
 assert.notEqual(pinDigest(secret,"venue","0123"),pinDigest(secret,"other","0123"));
 assert.equal(pinDigest(secret,"venue",1234),null);
 assert.equal(pinDigest(secret,"venue","12345"),null);
 assert.throws(()=>pinDigest("short","venue","1234"));
});
test("permission allowlist rejects unknown and duplicated permissions",()=>{
 assert.equal(validPermissions(["cards.print"]),true);
 assert.equal(validPermissions(["admin"]),false);
 assert.equal(validPermissions(["cards.print","cards.print"]),false);
});
test("session authorisation requires token, registered device, venue and current permission",async()=>{
 const token="a".repeat(43);
 const pool={query:async(sql,args)=>{assert.match(sql,/s.enabled=true/);assert.match(sql,/t.expires_at>now/);assert.deepEqual(args.slice(1),["device","venue","cards.print"]);assert.notEqual(args[0],token);return {rows:[{id:"staff"}]}}};
 assert.deepEqual(await authorise(pool,device,token,"cards.print"),{id:"staff"});
 assert.equal(await authorise(pool,device,"bad","cards.print"),null);
 assert.equal(await authorise(pool,device,token,"admin"),null);
});
test("blocked venue cannot test another PIN",async()=>{
 const calls=[];
 const db={query:async(sql)=>{calls.push(sql);return {rows:[{blocked:true}]}},release(){}};
 assert.equal(await login({connect:async()=>db},device,"1234",secret),null);
 assert.equal(calls.some(sql=>sql.includes("FROM epos_staff WHERE")),false);
 assert.equal(calls.at(-1),"COMMIT");
});

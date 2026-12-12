"use strict";
const {createHmac,createHash,randomBytes,randomUUID}=require("node:crypto");
const permissions=new Set(["cards.print","cards.lookup","orders.take","tables.move","bills.split","payments.take","items.void","discounts.apply","payments.refund","cards.adjust","products.edit","reports.view","staff.manage"]);
const hash=token=>createHash("sha256").update(token).digest("hex");
function pinDigest(secret,venue,pin){
 if(typeof secret!=="string"||Buffer.byteLength(secret)<32)throw Error("staff_pin_secret_not_configured");
 if(typeof pin!=="string"||!/^\d{4}$/.test(pin))return null;
 return createHmac("sha256",secret).update(venue+":"+pin).digest("hex");
}
function validPermissions(list){return Array.isArray(list)&&list.every(p=>permissions.has(p))&&new Set(list).size===list.length}
async function createStaff(pool,device,input,secret){
 const {name,pin,permissions:list}=input||{};
 const digest=pinDigest(secret,device.venue_id,pin);
 if(!digest||typeof name!=="string"||!name.trim()||name.length>100||!validPermissions(list))throw Error("invalid_staff");
 const id=randomUUID();
 await pool.query("INSERT INTO epos_staff(id,venue_id,name,pin_digest,permissions) VALUES($1,$2,$3,$4,$5)",[id,device.venue_id,name.trim(),digest,list]);
 return {id,name:name.trim(),permissions:list};
}
async function login(pool,device,pin,secret){
 const digest=pinDigest(secret,device.venue_id,pin);
 if(!digest)return null;
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  await db.query("INSERT INTO epos_staff_pin_limits(venue_id) VALUES($1) ON CONFLICT DO NOTHING",[device.venue_id]);
  const limit=(await db.query("SELECT failures,blocked_until,blocked_until>now() AS blocked FROM epos_staff_pin_limits WHERE venue_id=$1 FOR UPDATE",[device.venue_id])).rows[0];
  if(limit.blocked){await db.query("COMMIT");return null}
  const staff=(await db.query("SELECT id,name,permissions FROM epos_staff WHERE venue_id=$1 AND pin_digest=$2 AND enabled=true",[device.venue_id,digest])).rows[0];
  if(!staff){
   await db.query("UPDATE epos_staff_pin_limits SET failures=$2,blocked_until=CASE WHEN $2>=5 THEN now()+interval '5 minutes' ELSE NULL END WHERE venue_id=$1",[device.venue_id,(limit.blocked_until?0:limit.failures)+1]);
   await db.query("COMMIT");return null;
  }
  await db.query("UPDATE epos_staff_pin_limits SET failures=0,blocked_until=NULL WHERE venue_id=$1",[device.venue_id]);
  await db.query("DELETE FROM epos_staff_sessions WHERE device_id=$1 OR expires_at<=now()",[device.id]);
  const token=randomBytes(32).toString("base64url");
  await db.query("INSERT INTO epos_staff_sessions(token_hash,staff_id,device_id,expires_at) VALUES($1,$2,$3,now()+interval '15 minutes')",[hash(token),staff.id,device.id]);
  await db.query("COMMIT");
  return {token,name:staff.name,permissions:staff.permissions};
 }catch(e){await db.query("ROLLBACK");throw e}finally{db.release()}
}
async function authorise(pool,device,token,permission){
 if(typeof token!=="string"||!/^[-_A-Za-z0-9]{43}$/.test(token)||!permissions.has(permission))return null;
 const r=await pool.query("SELECT s.id,s.name FROM epos_staff_sessions t JOIN epos_staff s ON s.id=t.staff_id WHERE t.token_hash=$1 AND t.device_id=$2 AND s.venue_id=$3 AND s.enabled=true AND t.expires_at>now() AND $4=ANY(s.permissions)",[hash(token),device.id,device.venue_id,permission]);
 return r.rows[0]||null;
}
async function logout(pool,device,token){
 if(typeof token==="string"&&/^[-_A-Za-z0-9]{43}$/.test(token))await pool.query("DELETE FROM epos_staff_sessions WHERE token_hash=$1 AND device_id=$2",[hash(token),device.id]);
}
async function audit(pool,device,staff,action){
 await pool.query("INSERT INTO epos_staff_audit(venue_id,staff_id,device_id,action) VALUES($1,$2,$3,$4)",[device.venue_id,staff.id,device.id,action]);
}
module.exports={pinDigest,validPermissions,createStaff,login,authorise,logout,audit};

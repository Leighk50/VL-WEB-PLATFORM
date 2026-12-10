"use strict";

const {randomUUID}=require("node:crypto");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function moveTable(pool,{from,to,sourceId,destinationId,destinationVersion,merge,requestId},device){
 if(![from,to].every(n=>Number.isInteger(n)&&n>=1&&n<=11)||from===to||
    !uuid.test(sourceId)||!uuid.test(requestId)||typeof merge!=="boolean"||
    (destinationId!==null&&(!uuid.test(destinationId)||!/^\d+$/.test(destinationVersion)))||
    (merge&&destinationId===null))throw Error("Invalid table move");
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  // Use the same table row locks as opening a session, in a consistent order.
  await db.query("SELECT id FROM epos_tables WHERE id IN ($1,$2) ORDER BY id FOR UPDATE",[from,to]);
  const previous=await db.query("SELECT response FROM epos_idempotency WHERE device_id=$1 AND request_id=$2 AND venue_id=$3",
   [device.code,requestId,device.venue_id]);
  if(previous.rowCount){
   const result=previous.rows[0].response;
   if(result.type!=="tableMove"||result.from!==from||result.to!==to||result.sourceId!==sourceId||
      result.previousDestinationId!==destinationId||result.merged!==merge)throw Error("Move reference already in use");
   await db.query("COMMIT");
   return result;
  }
  const {rows}=await db.query(
   "SELECT id,table_id,venue_id,version,reservation_id FROM epos_sessions WHERE table_id IN ($1,$2) AND status='open' ORDER BY table_id FOR UPDATE",[from,to]);
  const source=rows.find(row=>Number(row.table_id)===from);
  const destination=rows.find(row=>Number(row.table_id)===to);
  if(!source||source.id!==sourceId||source.venue_id!==device.venue_id)throw Error("The source table has changed. Reopen it before moving.");
  if((destination?.id??null)!==destinationId||
     (destination&&(destination.venue_id!==device.venue_id||String(destination.version)!==String(destinationVersion)))){
   throw Error("The destination has changed. Check the tables and try again.");
  }
  if(destination){
   const {rows:[{occupied}]}=await db.query(`
    SELECT $2::text IS NOT NULL
      OR EXISTS(SELECT 1 FROM epos_orders WHERE session_id=$1)
      OR EXISTS(SELECT 1 FROM epos_payments WHERE session_id=$1)
      OR EXISTS(SELECT 1 FROM epos_tabs t WHERE t.session_id=$1 AND
        (t.label<>'Tab 1' OR t.status<>'open' OR EXISTS(SELECT 1 FROM epos_deposit_allocations a WHERE a.tab_id=t.id)))
      AS occupied`,[destination.id,destination.reservation_id]);
   if(occupied!==merge)throw Error(occupied?"Destination is occupied. Review it and confirm the merge.":"The destination is now empty. Check it again.");
  }
  if(merge){
   await mergeTabs(db,source.id,destination.id);
   await closeSession(db,source.id);
   await db.query("UPDATE epos_sessions SET version=version+1 WHERE id=$1",[destination.id]);
  }else{
   if(destination)await closeSession(db,destination.id);
   await db.query("UPDATE epos_sessions SET table_id=$2,version=version+1 WHERE id=$1",[source.id,to]);
  }
  await db.query("INSERT INTO epos_table_moves(id,session_id,from_table,to_table,staff_reference) VALUES($1,$2,$3,$4,$5)",
   [randomUUID(),source.id,from,to,device.code]);
  const result={type:"tableMove",sourceId,from,to,previousDestinationId:destinationId,sessionId:merge?destination.id:source.id,merged:merge};
  await db.query("INSERT INTO epos_idempotency(device_id,request_id,response,venue_id) VALUES($1,$2,$3,$4)",
   [device.code,requestId,JSON.stringify(result),device.venue_id]);
  await db.query("COMMIT");
  return result;
 }catch(error){
  await db.query("ROLLBACK");
  throw error;
 }finally{db.release()}
}

async function closeSession(db,id){
 await db.query("UPDATE epos_tabs SET status='closed' WHERE session_id=$1 AND status='open'",[id]);
 await db.query("UPDATE epos_sessions SET status='closed',closed_at=now(),version=version+1 WHERE id=$1",[id]);
}

async function mergeTabs(db,sourceId,destinationId){
 const {rows}=await db.query("SELECT id,session_id,label,status FROM epos_tabs WHERE session_id IN ($1,$2) ORDER BY label,id FOR UPDATE",[sourceId,destinationId]);
 const used=new Set(rows.filter(tab=>tab.session_id===destinationId).map(tab=>tab.label));
 let next=1;
 for(const tab of rows.filter(tab=>tab.session_id===sourceId)){
  let label=tab.label;
  while(used.has(label))label="Tab "+next++;
  if(!/^Tab [1-9][0-9]{0,2}$/.test(label)&&label!==tab.label)throw Error("No available bill tab numbers");
  used.add(label);
  const id=randomUUID();
  await db.query("INSERT INTO epos_tabs(id,session_id,label,status) VALUES($1,$2,$3,$4)",[id,destinationId,label,tab.status]);
  await db.query("UPDATE epos_orders SET session_id=$2,tab_id=$3 WHERE tab_id=$1",[tab.id,destinationId,id]);
  await db.query("UPDATE epos_payments SET session_id=$2,tab_id=$3 WHERE tab_id=$1",[tab.id,destinationId,id]);
  await db.query("UPDATE epos_deposit_allocations SET tab_id=$2 WHERE tab_id=$1",[tab.id,id]);
 }
}

module.exports={moveTable};

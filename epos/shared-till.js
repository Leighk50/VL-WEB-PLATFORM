"use strict";
const {randomUUID}=require("node:crypto");
const {openTable,addOrder}=require("./shared-orders");
async function getSession(pool,tableId){
 const result=await pool.query(`SELECT s.id AS "sessionId",s.version,t.id AS "tableId",
  (s.reservation_id IS NOT NULL
   OR EXISTS(SELECT 1 FROM epos_orders WHERE session_id=s.id)
   OR EXISTS(SELECT 1 FROM epos_payments WHERE session_id=s.id)
   OR EXISTS(SELECT 1 FROM epos_tabs b WHERE b.session_id=s.id AND
     (b.label<>'Tab 1' OR b.status<>'open' OR EXISTS(SELECT 1 FROM epos_deposit_allocations a WHERE a.tab_id=b.id)))) AS occupied,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',b.id,'label',b.label,'status',b.status,
   'items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',l.id,'name',l.product_name,'pricePence',l.unit_price_pence,
    'quantity',l.quantity,'servingOption',l.serving_option,'modifiers',l.modifiers,'instructions',l.instructions,'status',o.status)
    ORDER BY o.created_at,l.id)
    FROM epos_orders o JOIN epos_order_lines l ON l.order_id=o.id
    WHERE o.tab_id=b.id AND o.status<>'cancelled'),'[]'::jsonb))
   ORDER BY b.label) FROM epos_tabs b WHERE b.session_id=s.id),'[]'::jsonb) AS tabs
 FROM epos_tables t LEFT JOIN epos_sessions s ON s.table_id=t.id AND s.status='open'
 WHERE t.id=$1`,[tableId]);
 if(result.rowCount!==1)throw Error("Table not found");
 return result.rows[0];
}
async function addTab(pool,sessionId,label){
 if(!/^Tab [1-9][0-9]{0,2}$/.test(label))throw Error("Invalid tab label");
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  const session=await client.query("SELECT id FROM epos_sessions WHERE id=$1 AND status='open' FOR UPDATE",[sessionId]);
  if(session.rowCount!==1)throw Error("Session closed");
  const result=await client.query(`INSERT INTO epos_tabs(id,session_id,label)
   VALUES($1,$2,$3) ON CONFLICT(session_id,label) DO UPDATE SET label=EXCLUDED.label
   RETURNING id,label`,[randomUUID(),sessionId,label]);
  await client.query("UPDATE epos_sessions SET version=version+1 WHERE id=$1",[sessionId]);
  await client.query("COMMIT");return result.rows[0];
 }catch(e){await client.query("ROLLBACK");throw e}finally{client.release()}
}
function validatedLines(catalogue,requested){
 if(!Array.isArray(requested)||requested.length<1||requested.length>30)throw Error("Select 1 to 30 items");
 const products=[...catalogue.wet,...catalogue.food];
 return requested.map(line=>{
  const p=products.find(x=>x.id===line.productId&&x.available===true);
  if(!p)throw Error("Product unavailable");
  if(typeof line.measure!=="string"||!Object.hasOwn(p.measures||{},line.measure))throw Error("Invalid measure");
  const price=p.measures[line.measure];
  if(!Number.isSafeInteger(price)||price<=0)throw Error("Product price unavailable");
  if(!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>20)throw Error("Invalid quantity");
  if(line.modifiers!==undefined&&(!Array.isArray(line.modifiers)||line.modifiers.length))throw Error("Modifiers not enabled in shared test yet");
  const starter=p.category==="Starters";
  const option=line.servingOption|| (starter?"starter":"standard");
  if(!((starter&&["starter","with_mains","main_portion"].includes(option))||(!starter&&option==="standard")))throw Error("Invalid serving option");
  const finalPrice=option==="main_portion"?price*2:price;
  if(!Number.isSafeInteger(finalPrice))throw Error("Invalid price");
  return {productId:p.id,name:p.name+" · "+line.measure,quantity:line.quantity,unitPricePence:finalPrice,servingOption:option,modifiers:[],instructions:""};
 });
}
async function submitOrder(pool,catalogue,{tableId,tabId,requestId,lines},device){
 if(!Number.isInteger(tableId)||tableId<1||tableId>11)throw Error("Invalid table");
 const checked=validatedLines(catalogue,lines);
 const table=await getSession(pool,tableId);
 if(!table.sessionId)throw Error("Open the table first");
 if(!table.tabs.some(t=>t.id===tabId&&t.status==="open"))throw Error("Select an open bill tab");
 return addOrder(pool,{sessionId:table.sessionId,tabId,deviceId:device.id,requestId,lines:checked});
}
async function attachQuickSale(pool,catalogue,{tableId,sessionId,tabId,requestId,lines},device){
 const checked=validatedLines(catalogue,lines);
 const text=value=>{
  if(typeof value!=="string"||value.length>1000)throw Error("Invalid line details");
  return value;
 };
 for(const [index,line] of lines.entries()){
  const item=checked[index];
  const modifier=text(line.modifier||"");
  if(line.modifierProductId){
   const mixer=catalogue.wet.find(p=>p.id===line.modifierProductId&&p.available&&p.category==="Soft Drinks");
   const price=mixer?.priceLevelsPence?.[0];
   if(!Number.isSafeInteger(price)||price<=0)throw Error("Mixer price unavailable");
   item.unitPricePence+=price;
  }
  if(item.unitPricePence!==line.price)throw Error("Quick Sale price differs from the catalogue");
  const note=text(line.note||"");
  const details=[modifier,...(line.garnishes||[]),line.foodChoice||"",...(line.allergens||[]).map(value=>"ALLERGY: "+value)];
  if(details.length>30)throw Error("Too many line details");
  item.instructions=text([...details.filter(Boolean).map(text),note].filter(Boolean).join(" · "));
 }
 return addOrder(pool,{sessionId,tabId,deviceId:device.id,requestId,lines:checked,alreadySent:true,expectedTableId:tableId});
}
module.exports={attachQuickSale,getSession,addTab,validatedLines,submitOrder,openTable};

"use strict";
// Read-only migration audit. Not a release sign-off or publication endpoint.
function compareCatalogue(legacy, database) {
  if (!Array.isArray(legacy) || !Array.isArray(database)) throw Error("invalid_catalogue");
  const byId = new Map(), seen = new Set(), differences = [];
  for (const row of database) {
    if (row.legacySourceId == null) continue;
    if (typeof row.legacySourceId !== "string" || !row.legacySourceId || byId.has(row.legacySourceId)) throw Error("invalid_database_mapping");
    byId.set(row.legacySourceId, row);
  }
  const equalMeasures = (a,b) => {
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) return false;
    const ak=Object.keys(a), bk=Object.keys(b);
    return ak.length===bk.length && ak.every(k=>Object.hasOwn(b,k)&&Number.isSafeInteger(a[k])&&a[k]>=0&&a[k]===b[k]);
  };
  for (const p of legacy) {
    if (typeof p.sourceId !== "string" || !p.sourceId || seen.has(p.sourceId)) throw Error("invalid_legacy_mapping");
    seen.add(p.sourceId);
    const d=byId.get(p.sourceId);
    if (!d) { differences.push({sourceId:p.sourceId,fields:["missing_database_product"]}); continue; }
    const fields=[];
    if (p.name!==d.name) fields.push("name");
    if (p.category!==d.category) fields.push("category");
    if (p.active!==d.active) fields.push("active");
    if (p.printerRole!==d.printerRole) fields.push("printerRole");
    if (p.pricePence!==d.pricePence) fields.push("pricePence");
    if (!equalMeasures(p.measures,d.measures)) fields.push("measures");
    if (fields.length) differences.push({sourceId:p.sourceId,fields});
  }
  for (const id of byId.keys()) if (!seen.has(id)) differences.push({sourceId:id,fields:["missing_legacy_product"]});
  const unmappedActive = database.filter(d=>d.legacySourceId==null&&d.active===true).length;
  return {matchedCount:legacy.filter(p=>byId.has(p.sourceId)).length,differences,unmappedActive,readyForReview:differences.length===0&&unmappedActive===0};
}
async function auditCatalogue(pool, legacy) {
  const venue=await pool.query("SELECT id FROM epos_venues WHERE code='VL'");
  if(venue.rowCount!==1) throw Error("venue_missing");
  const result=await pool.query(`SELECT legacy_source_id AS "legacySourceId",name,category,active,printer_role AS "printerRole",price_pence AS "pricePence",measures FROM epos_catalogue_products WHERE venue_id=$1`,[venue.rows[0].id]);
  return compareCatalogue(legacy,result.rows);
}
module.exports={compareCatalogue,auditCatalogue};

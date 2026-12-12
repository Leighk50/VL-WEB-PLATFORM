"use strict";

const {randomBytes} = require("node:crypto");
const kinds = new Set(["gift", "loyalty", "charity"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const codePattern = /^VL-[0-9A-F]{24}$/;

function normalizeCode(input) {
 const code = typeof input === "string" ? input.trim().toUpperCase() : "";
 return codePattern.test(code) ? code : null;
}

async function getBatch(db, id) {
 if (typeof id !== "string" || !uuidPattern.test(id)) return [];
 const {rows} = await db.query(
  `SELECT b.kind,b.quantity,c.code,c.position FROM epos_card_batches b
   JOIN epos_cards c ON c.batch_id=b.id AND c.venue_id=b.venue_id
   JOIN epos_venues v ON v.id=b.venue_id
   WHERE v.code='VL' AND b.id=$1 ORDER BY c.position`, [id]
 );
 // Never reprint an incomplete or inconsistent batch. Return the original public shape.
 if (!rows.length || !Number.isInteger(rows[0].quantity) || rows[0].quantity < 1 || rows[0].quantity > 100 || rows.length !== rows[0].quantity) return [];
 const seen = new Set();
 for (const [index, row] of rows.entries()) {
  if (row.quantity !== rows.length || row.kind !== rows[0].kind || !kinds.has(row.kind) || row.position !== index + 1 || typeof row.code !== "string" || normalizeCode(row.code) !== row.code || seen.has(row.code)) return [];
  seen.add(row.code);
 }
 return rows.map(({kind, code}) => ({kind, code}));
}

async function registerBatch(pool, input) {
 if (!input || typeof input !== "object" || Array.isArray(input)) return null;
 const {id, kind, quantity} = input;
 if (typeof id !== "string" || !uuidPattern.test(id) || !kinds.has(kind) || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
  return null;
 }
 const db = await pool.connect();
 try {
  await db.query("BEGIN");
  const created = await db.query(
   `INSERT INTO epos_card_batches(id,venue_id,kind,quantity)
    VALUES($1,(SELECT id FROM epos_venues WHERE code='VL'),$2,$3)
    ON CONFLICT(id) DO NOTHING RETURNING venue_id`, [id, kind, quantity]
  );
  if (created.rowCount) {
   const codes = Array.from({length:quantity}, () => "VL-" + randomBytes(12).toString("hex").toUpperCase());
   await db.query(
    `INSERT INTO epos_cards(code,batch_id,venue_id,position)
     SELECT code,$1,$2,position FROM unnest($3::text[]) WITH ORDINALITY AS cards(code,position)`,
    [id, created.rows[0].venue_id, codes]
   );
  }
  const cards = await getBatch(db, id);
  if (cards.length !== quantity || cards[0].kind !== kind) {
   await db.query("ROLLBACK");
   return null;
  }
  await db.query("COMMIT");
  return cards;
 } catch (error) {
  await db.query("ROLLBACK");
  throw error;
 } finally {
  db.release();
 }
}

async function lookupCard(pool, venueId, code) {
 if (typeof venueId !== "string" || !venueId || typeof code !== "string" || normalizeCode(code) !== code) return null;
 const {rows} = await pool.query(
  `SELECT c.code,b.kind FROM epos_cards c
   JOIN epos_card_batches b ON b.id=c.batch_id AND b.venue_id=c.venue_id
   WHERE c.venue_id=$1 AND c.code=$2`, [venueId, code]
 );
 return rows[0] || null;
}

module.exports = {getBatch, lookupCard, normalizeCode, registerBatch, uuidPattern};

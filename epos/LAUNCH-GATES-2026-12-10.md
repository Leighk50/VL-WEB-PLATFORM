# EPOS release gates and menu prototype — 2026-12-10

This branch is isolated from automatic staging and production deployment. No real data, credentials or live prices are used.

## Critical finding
The staging server imports catalogue-data.json and passes it to sharedTill.submitOrder; product-management writes to epos_catalogue_products. catalogue-reconciliation.importMissing explicitly returns tillCatalogueUnchanged:true. A back-office price edit therefore cannot be assumed to change shared till order pricing. Database-to-till parity must be verified before central price publication.

Read-only audit: from a trusted staging environment, call auditCatalogue(pool, require('./catalogue-reconciliation').normalized()). No route is exposed. Compare mapped records and resolve missing/unmapped products; a zero-drift result is a prerequisite, not a release sign-off. node --test epos/catalogue-drift-audit.test.js. Tests exercised the functions against fixtures in a JS runtime; no actual staging database query.

## Proposed publication contract
Use venue-scoped immutable release IDs, approved prices in integer pence, stable product/measure identifiers, effective timestamps and customer-safe public projection. Build one transaction switching the active revision and recording an outbox event; subscribers check the revision and acknowledge. Existing order lines retain charged prices; an order with stale menu revision prompts staff to confirm the current price. Never publish a scheduled price change during service; manual emergency availability/allergen holds may be immediate. A supplier spec change marks impacted recipes unverified; suppress old claims and hold affected dish until chef approval or an independently verified alternate process. Separate allergen approval from price approval. No public endpoint for private recipes/costs or till credentials.

## Go-live gates (unverified until physical/staging evidence)
- G1 Catalogue: reconcile wet/food products, measures, VAT and display flags; price parity across tills; 175ml absent; price change does not reprice existing order.
- G2 Two tills/iPad: simultaneous orders, timeout retry (same request ID), table transfer, split tabs and reconnect; no missing/duplicate items.
- G3 Print: kitchen/bar routes, modifiers and table transfer; paper out/disconnect/retry, no duplicate receipts; drawer operation with physical till.
- G4 PaymentSense: approved/declined/cancelled/timeout, duplicate callback, split and refund; reconcile till totals to provider.
- G5 Reservations/legacy deposits/gift cards: one redemption, two-main-meal charity condition, no balance underflow, accounting trace; imported deposits reconcile.
- G6 Security and recovery: unauthorised endpoint, expired device registration, restore from backup to isolated environment, manager permissions, offline procedure.
- G7 Staff sign-off: complete mock service, cash-up, manager sign-off and documented rollback to existing system.
Electronic menu pilot is not a launch gate; use printed menus until validated.

## Electronic menu prototype
Open public/epos-customer-menu-prototype.html locally; no web server needed. Demonstrates courses, large text, reset, sold-out label and simulated stale mode. Not a real kiosk, offline synchronisation or menu endpoint; no actual allergen or price data. Stale reset does not restore trust. A browser/physical-device test remains outstanding.

12 devices initially, one per customer, collect after ordering. At 12 arrivals per 40 minutes, if menu dwell is 20 minutes or less, 12 can suffice in ideal conditions; simultaneous burst of 12 uses all capacity. With a second group arriving before collection or one device charging, demand may exceed supply. Pilot measure handout-to-return at busy service, record peak simultaneous menus, battery and fallback use; retain printed copies. Target 8-hour measured runtime, kiosk restrictions, isolated Wi-Fi, current security updates, cleanable cover and charging safety. No purchase authorised.

Benchmark: Lightspeed Restaurant K-Series documents LAN sync, local printing, menu access and order taking while offline. Lindus needs evidence against these scenarios, not merely a web UI. FSA recommends written allergen information supported by staff conversation.
https://k-series-support.lightspeedhq.com/hc/en-us/articles/53028167251867-Offline-POS-functionality
https://www.food.gov.uk/business-guidance/download-your-allergen-icons-and-posters

BEGIN;
GRANT SELECT,INSERT ON epos_table_moves TO vl_epos_app;
GRANT UPDATE (session_id,tab_id) ON epos_orders,epos_payments TO vl_epos_app;
GRANT SELECT ON epos_payments,epos_deposit_allocations TO vl_epos_app;
GRANT UPDATE (tab_id) ON epos_deposit_allocations TO vl_epos_app;
COMMIT;

BEGIN;
CREATE TABLE IF NOT EXISTS epos_card_batches (
 id uuid PRIMARY KEY,
 venue_id uuid NOT NULL REFERENCES epos_venues(id),
 kind text NOT NULL CHECK (kind IN ('gift','loyalty','charity')),
 quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (id,venue_id)
);
CREATE TABLE IF NOT EXISTS epos_cards (
 code text PRIMARY KEY CHECK (code ~ '^VL-[0-9A-F]{24}$'),
 batch_id uuid NOT NULL,
 venue_id uuid NOT NULL,
 position integer NOT NULL CHECK (position BETWEEN 1 AND 100),
 UNIQUE (batch_id,position),
 FOREIGN KEY (batch_id,venue_id) REFERENCES epos_card_batches(id,venue_id)
);
GRANT SELECT,INSERT ON epos_card_batches,epos_cards TO vl_epos_app;
COMMIT;

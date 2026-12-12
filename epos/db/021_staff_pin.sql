BEGIN;
CREATE TABLE epos_staff (
 id uuid PRIMARY KEY, venue_id uuid NOT NULL REFERENCES epos_venues(id),
 name text NOT NULL, pin_digest text NOT NULL, permissions text[] NOT NULL DEFAULT '{}',
 enabled boolean NOT NULL DEFAULT true, UNIQUE(venue_id,pin_digest)
);
CREATE TABLE epos_staff_sessions (
 token_hash text PRIMARY KEY, staff_id uuid NOT NULL REFERENCES epos_staff(id),
 device_id uuid NOT NULL REFERENCES epos_devices(id), expires_at timestamptz NOT NULL
);
CREATE TABLE epos_staff_pin_limits (
 venue_id uuid PRIMARY KEY REFERENCES epos_venues(id),
 failures integer NOT NULL DEFAULT 0, blocked_until timestamptz
);
CREATE TABLE epos_staff_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 venue_id uuid NOT NULL REFERENCES epos_venues(id), staff_id uuid NOT NULL REFERENCES epos_staff(id),
 device_id uuid NOT NULL REFERENCES epos_devices(id), action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;

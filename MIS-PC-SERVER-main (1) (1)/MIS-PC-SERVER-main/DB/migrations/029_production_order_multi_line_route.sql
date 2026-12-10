-- Production orders can be configured to run through an admin-selected,
-- ordered route of production lines. Existing orders remain compatible and
-- retain the legacy behavior until replaced with a configured route.
ALTER TABLE production_orders
  ADD COLUMN route_configured TINYINT(1) NOT NULL DEFAULT 0 AFTER line_id;

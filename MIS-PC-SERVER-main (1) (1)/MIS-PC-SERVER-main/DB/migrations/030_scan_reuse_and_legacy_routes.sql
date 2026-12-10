-- Persist QR reuse provenance and add the indexes used by scan locking,
-- duplicate checks and recent-scan reads.
ALTER TABLE production_order_items
  ADD COLUMN reassigned_to_order_id INT NULL AFTER status,
  ADD KEY idx_order_item_serial (serial_no),
  ADD KEY idx_order_item_reassigned (reassigned_to_order_id);

ALTER TABLE scan_history
  ADD KEY idx_scan_duplicate_lookup (scanned_value, stage_id, line_id, status),
  ADD KEY idx_scan_latest_lookup (production_order_id, line_id, stage_id, status, scanned_at);

-- Existing orders did not have an admin-selected multi-line route. Snapshot
-- their configured primary-line flow so old orders remain enforceable after
-- deployment. This does not guess additional lines for a running order.
INSERT INTO production_order_stages
  (production_order_id, stage_id, sequence_order, next_expected_sequence, status)
SELECT
  legacy_routes.production_order_id,
  legacy_routes.stage_id,
  legacy_routes.sequence_order,
  legacy_routes.scanned_qty + 1,
  CASE
    WHEN legacy_routes.scanned_qty >= legacy_routes.target_qty THEN 'COMPLETED'
    WHEN legacy_routes.scanned_qty > 0 THEN 'RUNNING'
    ELSE 'PENDING'
  END
FROM (
  SELECT
    po.id AS production_order_id,
    psf.stage_id,
    po.target_qty,
    COUNT(DISTINCT sh.scanned_value) AS scanned_qty,
    ROW_NUMBER() OVER (
      PARTITION BY po.id
      ORDER BY psf.sequence_no, psf.stage_id
    ) AS sequence_order
  FROM production_orders po
  INNER JOIN product_stage_flow psf
    ON psf.product_id = po.product_id
   AND psf.line_id = po.line_id
  LEFT JOIN scan_history sh
    ON sh.production_order_id = po.id
   AND sh.stage_id = psf.stage_id
   AND sh.status = 'SUCCESS'
  WHERE COALESCE(po.route_configured, 0) = 0
    AND NOT EXISTS (
      SELECT 1
      FROM production_order_stages existing
      WHERE existing.production_order_id = po.id
    )
  GROUP BY po.id, psf.stage_id, po.target_qty, psf.sequence_no
) AS legacy_routes;

UPDATE production_orders po
SET po.route_configured = 1
WHERE COALESCE(po.route_configured, 0) = 0
  AND EXISTS (
    SELECT 1
    FROM production_order_stages pos
    WHERE pos.production_order_id = po.id
  );

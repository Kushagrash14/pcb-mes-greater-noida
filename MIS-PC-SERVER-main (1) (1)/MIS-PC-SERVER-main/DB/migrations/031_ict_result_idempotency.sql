-- FCT/ICT connector retries can repeat a request after a network timeout.
-- Keep a connector-generated key so the MES stores each queued result once.
ALTER TABLE ict_results
  ADD COLUMN connector_result_key CHAR(64) NULL,
  ADD UNIQUE KEY uq_ict_connector_result_key (connector_result_key);

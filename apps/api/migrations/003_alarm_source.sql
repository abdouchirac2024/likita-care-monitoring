-- The simulator does not retain messages: an alarm raised before we subscribed is never
-- delivered. We reconcile from GET /monitors, so an alarm can also come from polling.
ALTER TABLE alarm
  ADD COLUMN source text NOT NULL DEFAULT 'mqtt' CHECK (source IN ('mqtt', 'reconciled'));

-- The database, not the code, guarantees at most one open alarm per monitor and condition.
-- Without it a reconciled alarm and a real one could both stay open for the same condition.
CREATE UNIQUE INDEX alarm_one_open_idx
  ON alarm (monitor_id, parameter, COALESCE(operator, 'none'))
  WHERE cleared_at IS NULL;

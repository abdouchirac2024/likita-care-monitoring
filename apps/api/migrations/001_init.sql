-- Schema for the patient monitoring platform.
-- One row per received vitals MESSAGE (not per parameter): the simulator emits SpO2 and
-- temperature together under a single `sequence`, so splitting them would double the write
-- rate and make gap detection on `sequence` impossible.

-- Demographics shown in the mockups (bed, age, gestational weeks, midwife) are NOT published
-- by the simulator. They are seeded locally as fictional data.
CREATE TABLE patient (
  id                 text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  bed_label          text NOT NULL,
  display_name       text NOT NULL,
  age_years          integer CHECK (age_years BETWEEN 0 AND 130),
  gestational_weeks  integer CHECK (gestational_weeks BETWEEN 0 AND 45),
  parity             text,
  midwife            text,
  admitted_at        timestamptz
);

-- `id` is used to build an MQTT topic: the CHECK forbids '/', '+' and '#'.
CREATE TABLE monitor (
  id                   text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  patient_id           text NOT NULL REFERENCES patient(id),
  scenario             text,
  last_seen_at         timestamptz,
  last_sequence        bigint,
  -- Mirror of the simulator state, refreshed from GET /monitors after each command.
  running              boolean NOT NULL DEFAULT true,
  spo2_enabled         boolean NOT NULL DEFAULT true,
  temperature_enabled  boolean NOT NULL DEFAULT true,
  thresholds           jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_at            timestamptz
);
CREATE INDEX monitor_patient_idx ON monitor (patient_id);

-- Append-only. The application never updates or deletes a row here.
CREATE TABLE vital_reading (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  monitor_id   text NOT NULL REFERENCES monitor(id),
  patient_id   text NOT NULL REFERENCES patient(id),
  sequence     bigint NOT NULL CHECK (sequence >= 0),
  measured_at  timestamptz NOT NULL,                 -- device clock
  received_at  timestamptz NOT NULL DEFAULT now(),   -- server clock
  scenario     text,
  spo2         numeric(5,2) CHECK (spo2 BETWEEN 0 AND 100),         -- null = probe off
  temperature  numeric(5,2) CHECK (temperature BETWEEN 0 AND 60),   -- null = parameter off
  -- Idempotency: a redelivery repeats the three values; a simulator restart replays
  -- sequence 1 with a different measured_at, so it is kept.
  CONSTRAINT vital_reading_dedup UNIQUE (monitor_id, sequence, measured_at)
);
CREATE INDEX vital_reading_history_idx ON vital_reading (monitor_id, measured_at DESC, id DESC);

-- Alarms are produced by the simulator; we store them and track their life cycle.
-- `raised` inserts, `cleared` completes the same alertId.
CREATE TABLE alarm (
  alert_id         uuid PRIMARY KEY,
  monitor_id       text NOT NULL REFERENCES monitor(id),
  patient_id       text NOT NULL REFERENCES patient(id),
  type             text NOT NULL CHECK (type IN ('threshold', 'technical')),
  severity         text NOT NULL CHECK (severity IN ('critical', 'warning')),
  parameter        text NOT NULL CHECK (parameter IN ('spo2', 'temperature')),
  operator         text CHECK (operator IN ('lt', 'gt')),
  threshold        numeric(5,2),
  message          text NOT NULL,
  raised_at        timestamptz NOT NULL,
  raised_value     numeric(5,2),
  cleared_at       timestamptz,
  cleared_value    numeric(5,2),
  acknowledged_at  timestamptz,
  acknowledged_by  text,
  ack_reason       text,
  ack_comment      text,
  CHECK (cleared_at IS NULL OR cleared_at >= raised_at),
  -- A reason is mandatory when acknowledging (brief + mockup 2b).
  CHECK ((acknowledged_at IS NULL) = (acknowledged_by IS NULL)),
  CHECK ((acknowledged_at IS NULL) = (ack_reason IS NULL))
);
CREATE INDEX alarm_history_idx ON alarm (raised_at DESC);
CREATE INDEX alarm_active_idx ON alarm (monitor_id, raised_at DESC) WHERE cleared_at IS NULL;

-- Nothing is dropped silently: anything we cannot interpret is kept byte for byte.
CREATE TABLE rejected_message (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic        text NOT NULL,
  payload      bytea NOT NULL,
  reason       text NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rejected_message_recent_idx ON rejected_message (received_at DESC);

-- Gap in `sequence` = messages the broker never delivered to us. Shown in the UI.
CREATE TABLE sequence_gap (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  monitor_id     text NOT NULL REFERENCES monitor(id),
  from_sequence  bigint NOT NULL,
  to_sequence    bigint NOT NULL CHECK (to_sequence >= from_sequence),
  missing_count  integer NOT NULL CHECK (missing_count > 0),
  detected_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (monitor_id, from_sequence, to_sequence)
);
CREATE INDEX sequence_gap_recent_idx ON sequence_gap (monitor_id, detected_at DESC);

-- Transactional outbox: a command exists in the database before it exists on MQTT.
-- The simulator does not acknowledge commands, so CONFIRMED comes from polling
-- GET /monitors and seeing the requested state applied.
CREATE TABLE device_command (
  id            uuid PRIMARY KEY,
  monitor_id    text NOT NULL REFERENCES monitor(id),
  type          text NOT NULL,
  payload       jsonb NOT NULL,
  status        text NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING', 'SENT', 'CONFIRMED', 'FAILED', 'EXPIRED')),
  attempts      integer NOT NULL DEFAULT 0,
  error         text,
  requested_by  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  sent_at       timestamptz,
  confirmed_at  timestamptz
);
CREATE INDEX device_command_due_idx ON device_command (created_at) WHERE status IN ('PENDING', 'SENT');
CREATE INDEX device_command_monitor_idx ON device_command (monitor_id, created_at DESC);

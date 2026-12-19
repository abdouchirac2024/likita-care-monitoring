-- Fictional demographics matching the mockups. Idempotent: safe to re-run.
INSERT INTO patient (id, bed_label, display_name, age_years, gestational_weeks, parity, midwife, admitted_at) VALUES
  ('PAT-0001', 'Lit 1', 'Patiente fictive', 27, 38, 'G1P0', 'H. Issa',   now() - interval '5 hour'),
  ('PAT-0002', 'Lit 2', 'Patiente fictive', 27, 38, 'G2P1', 'H. Issa',   now() - interval '5 hour'),
  ('PAT-0003', 'Lit 3', 'Patiente fictive', 27, 38, 'G1P0', 'A. Moussa', now() - interval '4 hour'),
  ('PAT-0004', 'Lit 4', 'Patiente fictive', 27, 38, 'G3P2', 'A. Moussa', now() - interval '3 hour'),
  ('PAT-0005', 'Lit 5', 'Patiente fictive', 27, 38, 'G2P1', 'H. Issa',   now() - interval '2 hour')
ON CONFLICT (id) DO NOTHING;

INSERT INTO monitor (id, patient_id) VALUES
  ('MON-001', 'PAT-0001'), ('MON-002', 'PAT-0002'), ('MON-003', 'PAT-0003'),
  ('MON-004', 'PAT-0004'), ('MON-005', 'PAT-0005')
ON CONFLICT (id) DO NOTHING;

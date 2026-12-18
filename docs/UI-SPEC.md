# UI specification, read from the Figma mockups

Scope note from the mockups, "Notes pour les candidats":

> **Périmètre : Fullstack = les 3 écrans web + la modale d'acquittement.**
> Flutter = écrans mobiles 1 et 2 obligatoires, 3 et 4 en bonus.

**The 4 mobile screens are for the Flutter position. We build 3 web screens + 1 modal.**

Mockups are a guide: another design is allowed only if it is *clearer and more complete*.

## Rules that apply everywhere

- An alarm is never signalled by colour alone: **border + icon + text**.
- An unavailable value shows **« – – »**, never 0.
- The connection state is **always visible** (header badge « Live · connecté »).
- Patients in alarm are listed **first**.
- Error messages are generic; the technical cause goes to the logs.
- UI in French. Identifiers (`MON-001`..`005`, `PAT-0001`..`0005`), thresholds and states are the
  simulator's.

## Shared shell

Header: app title + « Maternité · Salle de travail », connection badge, live clock.
Tabs: **Vue d'ensemble** · **Détail patient** · **Alarmes et seuils** (badge = active alarm count).
The sound control is **not** in the mockups: the brief says we place it ourselves → header, next to
the connection badge.

## Screen 1 — Vue d'ensemble

- Subtitle: « 5 moniteurs · les patients en alarme sont affichés en premier ».
- 4 KPI cards: **Moniteurs actifs** `4/5 · 1 arrêté` · **Alarmes actives** `1 · SpO2 basse` ·
  **Alertes techniques** `1 · capteur débranché` · **Dernière donnée reçue** `1 s · aucune perte
  détectée`.
- Filter chips `Tous · 5` `En alarme · 2` `Stables · 2` `Arrêtés · 1`, a search box
  (« Rechercher un lit ou un patient ») and a « Trier par : Gravité » select.
- Monitor card: bed, `PAT-000x · MON-00x`, demographics, status badge
  (Alarme / Capteur débranché / Stable / Envoi arrêté), SpO2 and Température with units, two
  sparklines with a dashed threshold line, footer « Dernière donnée il y a 1 s · séquence 1 284 ».
  A card in alarm gets a coloured banner: « SpO2 86 % < 90 % · depuis 00:42 ».
- Right panel « Alarmes en cours » with elapsed time per alarm, « Terminées aujourd'hui : 3 » and
  a link to the history.

## Screen 2 — Détail patient (the one they judge)

- Patient header: bed + patient id, status badge, demographics, midwife, monitor, scenario,
  « Dernière donnée il y a 1 s · n° 1 284 », button « Arrêter l'envoi ».
- Alarm banner: severity, value vs threshold, « Depuis 00:42 · déclenchée à 14:31:25 · 2e épisode
  en 15 min · non acquittée », button « Acquitter… ».
- Controls: **Période `1 min` / `15 min` / `1 h`**, checkboxes « Suivre en direct », « Marqueurs
  d'alarme », « Zone normale ».
- Two chart cards (SpO2, Température), each with: big current value, **period statistics**
  (Min / Max / Moyenne / Temps sous seuil), a state badge, a dashed threshold line, a shaded
  out-of-range band, **vertical markers at alarm starts**, and a **hover tooltip** giving time,
  value, threshold and the alarm number.
- « Seuils d'alarme » panel: three sliders (SpO2 <, Température <, Température >) with a numeric
  box, the current value shown beside it, a badge « Aperçu non appliqué », and
  « Annuler » / « Appliquer ». **The preview moves the threshold line on the chart before anything
  is sent to the monitor.**
- « Journal des événements »: timestamped entries — alarm raised, command sent (« Confirmée par le
  moniteur en 180 ms »), acknowledgement with its reason and author, probe disconnected with the
  **missing sequence range** (« séquences 1 090 → 1 099 »).
- « Frise des alarmes · dernière heure »: horizontal timeline, legend Critique / Technique / Commande.

## Screen 3 — Alarmes et seuils

- Table: État (Active·critique / Active·technique / Terminée), Début, Moniteur·patient, Paramètre,
  Valeur, Seuil, Durée, Acquittée par, action. Filters `Toutes` `Actives` `Critiques` `Techniques`,
  a monitor select, a period select, pagination, « Exporter (CSV) ».
- Second table « Seuils et envoi par moniteur »: per monitor, the three thresholds, whether each
  parameter is sent, the sending state (**Actif / En attente… / Arrêté**), « Modifier » /
  « Démarrer ». Caption: « Une modification envoie une commande au moniteur ; la ligne affiche
  "En attente" jusqu'à confirmation. »

## Modal 2b — Acquittement

- Header « Acquitter l'alarme SpO2 · Lit 2 », info strip: Valeur, Seuil, Depuis, Déclenchée.
- **« Motif (obligatoire) »**, four radio options: patiente examinée / capteur repositionné /
  fausse alarme / autre. Optional free comment.
- Helper text, to reproduce: « L'acquittement coupe le son, pas l'alarme : elle reste affichée tant
  que la SpO2 est sous le seuil. Votre nom et l'heure sont enregistrés. »

## Consequences for the backend

1. **The simulator does not provide patient demographics.** Bed number, age, `38 SA`, `G2P1`,
   admission time and midwife name appear in the mockups but not in any MQTT payload. They are
   **seeded locally** in a `patient` table, as fictional data. Documented as an assumption.
2. **« aucune perte détectée » and « séquences 1 090 → 1 099 » require gap detection** on
   `sequence`. Listed as bonus B3 in the brief, but shown in the mockups: implement it.
3. **« En attente… » until confirmation** needs a command life cycle. The simulator does not
   acknowledge commands over MQTT; `GET http://localhost:8080/monitors` returns the current
   thresholds, active parameters and running state. Confirmation = poll that endpoint after
   publishing, then flip the row to « Actif ». Document the mechanism and its latency.
4. Period statistics (min, max, average, time below threshold) are computed over the selected
   window: compute them in SQL, not in the browser.

## Priority inside 8 hours

| | Must ship | Cut first if late |
|---|---|---|
| Vue d'ensemble | cards, states, alarm-first order, KPI | search, sort, filter chips |
| Détail patient | period selector, both charts, threshold line, live follow, alarm banner | hover tooltip, alarm markers, timeline, period stats |
| Seuils | panel + apply + « En attente » | live preview, « Appliquer à tous » |
| Alarmes | plain table + acknowledge | CSV export, filters, pagination |
| Modale | **mandatory reason — never cut** | optional comment |
| Son | **the whole state machine — never cut** | — |

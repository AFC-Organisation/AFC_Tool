# Release notes

## v2.0.5 (2026-12-31)

- Bugfix: mailen werkt weer op Vercel
- Inschrijfformulier: verplichte kaart met onderwijsinstelling, faculteit, opleiding, studiejaar en kanaal
- Data-analyse: antwoorden genormaliseerd (hoofdletters, spelling) en nieuwe grafiek per instelling
- Bugfix: data-analyse telt eigen inschrijvingen juist mee, zonder uitgeschreven personen en wachtlijst
- TicketTailor-import bewaart het uur als dat in de export staat
- Kapotte imports en ongebruikte code opgeruimd
- `schema-post-v2.sql` bouwt de volledige database van nul op; `npm run db:check` bewaakt dat het actueel blijft
- **Database:** `schema-migration-to-v205.sql`, uitvoeren vóór de deploy

## v2.0.4 (2026-12-30)

- Security-audit: strengere toegang, limieten op publieke formulieren, packages zonder bekende CVE's
- White paper en presentatie toegevoegd
- **Database:** `schema-migration-to-v204-security.sql`, uitvoeren ná de deploy

## v2.0.3 (2026-12-19)

- Debugpagina om verbindingen te testen

## v2.0.2 (2026-12-19)

- Embed-pagina's voor afcgent.be: `/embed/events`, `/embed/workshops`, `/embed/projects`
- Zichtbaarheid op de website instelbaar per event
- Mailing via Postal
- Ticketing-inschrijvingen automatisch importeren voor data-analyse
- TicketTailor-API weg, historische data hardcoded
- **Database:** `schema-migration-to-v202.sql`

## v2.0.1 (2026-12-17)

- Aparte instellingenpagina voor ticketing per event
- Opgemaakte eventbeschrijvingen
- Handleiding om zelf te hosten (Ubuntu + Apache)
- UI/UX-verbeteringen
- **Database:** `schema-migration-to-v201.sql`

## v2.0.0 (2026-12-15)

- Eigen ticketing: inschrijven, wachtlijst, QR-tickets en check-in
- Mailing naar deelnemers
- Feedbackformulieren
- **Database:** `schema-migration-to-v2.sql`

## v1.x (2026-05/2026-11)

- 2026-11: QR-generator, TicketTailor-overzicht, SharePoint-link
- 2026-08: rollen per event, prullenbak, e-mailexport, eventfilter in de analyse
- 2026-05: to-do's per event, uitgebreidere analyse

## v1.0 (2026-04-28)

- Eerste versie: academiejaren, evenementen, CSV-import, data-analyse

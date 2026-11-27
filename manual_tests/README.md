# Handtests — e-rechnung-schreiber

Reine Bibliothek ohne Oberfläche. Geprüft wird in der App, die sie einbindet:

1. Eine erzeugte PDF-Rechnung mit erfundenen Daten öffnen. Erwartet: lesbare Seite, Anhang `factur-x.xml`.
2. Die XML in einem E-Rechnungs-Prüfer prüfen. Erwartet: keine Fehler.

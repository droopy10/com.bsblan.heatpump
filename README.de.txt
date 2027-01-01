Steuern Sie Ihre Heizung lokal über einen BSB-LAN-Adapter, ganz ohne Cloud: Wärmepumpen und Heizkessel mit einem Regler vom Typ Siemens, Brötje oder Elco (BSB- oder LPB-Bus).

Die App liest und schreibt die Parameter des Reglers über die JSON-API von BSB-LAN: Betriebsarten für Heizung, Warmwasser und Kühlung, Komfort- und reduzierte Sollwerte, Warmwasser-Push, Zeitprogramme sowie die an den Regler gesendete Raumtemperatur.

Beim Hinzufügen prüft die App, welche Werte Ihr Regler liefert, und bietet nur diese an. Sie kann ein Gerät „Regelung“ für die Einstellungen sowie schreibgeschützte Statusgeräte (Warmwasser, Heizung, Kühlung) mit Zuständen, Temperaturen, Sollwerten, dem heutigen Zeitprogramm und Energie anlegen – alles in Insights und in Flows verfügbar. Hat der Regler einen 2. oder 3. Heizkreis, bietet die App zusätzlich ein Gerät pro Heizkreis mit Betriebsart, Sollwerten, Status und heutigem Programm an. Über die Einstellung „Zusätzliche Parameter“ lässt sich außerdem jeder andere BSB-Parameter anzeigen: einfach seine Nummer eingeben.

Voraussetzungen: ein BSB-LAN-Adapter, der im lokalen Netzwerk erreichbar ist (getestet mit BSB-LAN 5.1; Version 3.x oder neuer empfohlen). Beim Hinzufügen seine Adresse eingeben (z. B. 192.168.1.50 oder 192.168.1.50:8080) und gegebenenfalls den Passkey. Ist in BSB-LAN die HTTP-Authentifizierung aktiviert, benutzer:passwort@192.168.1.50 eingeben.

Während eines Warmwasser-Push kann die App den Warmwassersollwert anheben und ihn am Ende wieder zurücksetzen (standardmäßig aus, siehe Einstellungen des Geräts „Regelung“).

Ein Dashboard-Widget zeigt Heizung, Kühlung, Warmwasser und Wärmepumpe auf einen Blick, mit einer Taste zum Starten oder Stoppen des Warmwasser-Push.

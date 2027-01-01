Bedien uw verwarming lokaal via een BSB-LAN-adapter, zonder cloud: warmtepompen en cv-ketels met een regelaar van het type Siemens, Brötje of Elco (BSB- of LPB-bus).

De app leest en schrijft de parameters van de regelaar via de JSON-API van BSB-LAN: modi voor verwarming, warm water en koeling, comfort- en gereduceerde setpoints, warmwater-boost, tijdprogramma's en de kamertemperatuur die naar de regelaar wordt gestuurd.

Bij het toevoegen controleert de app welke waarden uw regelaar levert en biedt alleen die aan. Ze kan een apparaat „Regeling” voor de instellingen aanmaken, plus alleen-lezen statusapparaten (warm water, verwarming, koeling) met statussen, temperaturen, setpoints, het tijdprogramma van vandaag en energie, allemaal beschikbaar in Insights en Flows. Heeft de regelaar een 2e of 3e verwarmingscircuit, dan biedt de app ook een apparaat per circuit aan, met modus, setpoints, status en programma van vandaag. Met de instelling „Extra parameters” toont u bovendien elke andere BSB-parameter: voer gewoon het nummer in.

Vereisten: een BSB-LAN-adapter die bereikbaar is in uw lokale netwerk (getest met BSB-LAN 5.1; versie 3.x of nieuwer aanbevolen). Voer bij het toevoegen het adres in (bijvoorbeeld 192.168.1.50 of 192.168.1.50:8080) en, indien ingesteld, de passkey. Is HTTP-authenticatie in BSB-LAN ingeschakeld, voer dan gebruiker:wachtwoord@192.168.1.50 in.

Tijdens een warmwater-boost kan de app het warmwatersetpoint verhogen en aan het einde terugzetten (standaard uit, zie de instellingen van het apparaat „Regeling”).

Een dashboardwidget toont verwarming, koeling, warm water en warmtepomp in één oogopslag, met een knop om een warmwater-boost te starten of te stoppen.

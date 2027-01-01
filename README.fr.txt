Pilotez votre chauffage en local via un adaptateur BSB-LAN, sans passer par le cloud : pompes à chaleur et chaudières équipées d'un régulateur de type Siemens, Brötje ou Elco (bus BSB ou LPB).

L'app lit et écrit les paramètres du régulateur par l'API JSON de BSB-LAN : modes chauffage, eau chaude et refroidissement, consignes confort et réduite, forçage de l'eau chaude, programmes horaires, et température ambiante envoyée au régulateur.

À l'ajout, l'app vérifie quelles valeurs votre régulateur fournit et ne propose que celles-là. Elle peut créer un appareil Régulation pour les réglages et des appareils Statut en lecture seule (chauffe-eau, chauffage, refroidissement) avec états, températures, consignes, programme horaire du jour et énergie, disponibles dans Insights et dans les Flows. Si le régulateur a un 2e ou un 3e circuit de chauffage, l'app propose aussi un appareil par circuit, avec son mode, ses consignes, son état et son programme du jour. Le réglage « Paramètres supplémentaires » permet aussi d'afficher n'importe quel autre paramètre BSB, en saisissant simplement son numéro.

Prérequis : un adaptateur BSB-LAN accessible sur votre réseau local (testé avec BSB-LAN 5.1 ; version 3.x ou plus récente recommandée). À l'ajout, saisissez son adresse (par exemple 192.168.1.50, ou 192.168.1.50:8080) et, le cas échéant, sa passkey. Si l'authentification HTTP est activée dans BSB-LAN, saisissez utilisateur:motdepasse@192.168.1.50.

Pendant un forçage de l'eau chaude, l'app peut monter la consigne eau chaude puis la remettre à la fin du forçage (désactivé par défaut, voir les réglages de l'appareil Régulation).

Un widget pour les tableaux de bord montre le chauffage, le refroidissement, l'eau chaude et la pompe à chaleur en un coup d'œil, avec un bouton pour lancer ou arrêter le forçage de l'eau chaude.

# Replay historique local (R4.4)

Utiliser `replay.html` depuis Alpha Dungeon. Les fichiers ne sont ni
transmis à un serveur, ni stockés dans le journal Daily. Un clic sur
« Coinbase » effectue une requête publique sans identifiants pour 96
bougies horaires BTC–USD spot, du 2 au 6 janvier 2025 UTC. Il n'y a pas
de remplissage des bougies manquantes ni de jeu de données de secours
qui se ferait passer pour le marché. Source : [Coinbase Exchange,
bougies historiques](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles).

## Données

- CSV strict : `openTime,time,open,high,low,close,volume` (séparateur
  virgule, décimales avec point). `openTime` est l'ouverture UTC, `time`
  la clôture UTC. Si seule la clôture est fournie, l'exécution utilise
  l'open de la ligne suivante et indique que son horaire n'est pas attesté.
- JSON v1 : `{version:1,source,bars:[…],features:{nom:[{observedAt,availableAt,value}]}}`.
  En plus des bougies, on peut importer spreads, funding comme signal,
  cotes externes, nouvelles quantifiées ou tout autre signal **numérique**.
  Le moteur exige un instant de publication distinct et vérifie que le
  signal était déjà disponible à la décision. Pas de report implicite :
  le budget de fraîcheur est explicite et vaut zéro par défaut.
- Un tableau racine `fundingEvents:[{time,rate,markPrice}]` peut alimenter
  les règlements de funding si l'option est activée. Événements fournis
  uniquement, prix de référence explicites et horodatage d'ouverture requis.
  Le moteur ne certifie ni la provenance ni la complétude d'un export local.
- Voir le [guide des formats](https://eclin-hub.github.io/alpha-dungeon-play/replay-format.html)
  pour les exemples complets. Le CSV ne contient pas de signaux externes.

## Exécution

La règle est évaluée à la clôture et produit une cible entre −100 % et
+100 %, exécutée à l'ouverture suivante. Les indicateurs ont une phase
d'initialisation. Si une entrée requise reste absente, périmée ou
invalide après cette phase, le test s'arrête avec un diagnostic. Coût
par unité de rotation et glissement fixe sont des hypothèses affichées
et réglables. Le dernier inventaire est valorisé, pas fermé de force.
Les shorts spot sont des positions de simulation, sans coût emprunteur
implicite. Pas de données météo ou de carnet inventées.

## Aucune réplication automatique de 0xHarpoon

Le premier mode est **mono-instrument**. Les canaux auxiliaires peuvent
décrire plusieurs places ou marchés, mais il n'y a ni exécution
multi-actifs ni machine de remplissage d'ordres au carnet, et pas de
traduction automatique des Blueprints D2. Un arbitrage YES + NO exige
deux jambes et leurs quantités exécutables ; une règle mono-instrument
ne l'approche pas fidèlement. Les résultats Daily et Gauntlet
restent séparés.

`node scripts/export-harpoon-replay.cjs --inspect capture.json` peut
diagnostiquer le schéma présent, sans en extraire les lignes. Le mode
`--export` ne convertit que le contrat de capture documenté et exige
des heures d'observation et de disponibilités explicites. Il ne faut
pas inventer de champ pour rendre un snapshot historique compatible.

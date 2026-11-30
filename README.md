# CanSat Mission Control — Anoia (2026–2027)

Web pública de demostració educativa de CanSat, amb connexió opcional a una placa ESP32 real per USB i transmissió/recepció MQTT a través de WebSockets segurs.

## Autoria i crèdits

**Ideació, disseny pedagògic i coordinació del desenvolupament:** Ignasi Sánchez Rodríguez.

**Marc educatiu:** Mentoria 4.0 — CRP Anoia.

**Desenvolupament tecnològic:** assistit amb eines d'intel·ligència artificial, sota la direcció, supervisió i validació del mentor.

Aquesta menció reconeix les aportacions a la proposta i al seu desenvolupament; no estableix una declaració de titularitat exclusiva ni substitueix els crèdits de les llibreries, eines o recursos de tercers.

## Què funciona

- **Demostració sense maquinari:** dues missions fictícies (INS Vallbona d'Anoia i Escola Pia), gràfics, reproducció, CSV i laboratori de comparació.
- **Web Serial real:** a Chrome/Edge d'escriptori, per HTTPS, connecta un ESP32 via USB, configura el baud rate (115200 o 9600) i registra les lectures amb l'opció «Iniciar enregistrament real». **El navegador no connecta cap dispositiu sense el permís explícit de l'usuari.**
- **MQTT real:** connecta a un **broker MQTT propi amb WebSockets segurs (WSS)** per publicar lectures rebudes de l'ESP32 o subscriure't a les emissions dels dos centres. No hi ha broker ni credencials preconfigurats: l'equip ha d'aportar un endpoint WSS actiu. Els navegadors no poden fer servir directament MQTT TCP al port 1883.
- **Històric local:** els vols reals es guarden a IndexedDB al navegador en aturar l'enregistrament. No s'envien a GitHub.
- **CSV:** exportació de dades reals, importació de dades històriques externes i representació de gràfics.

## Exemple d'ESP32 amb sensor BME280

L'esbós [esp32-bme280-json.ino](examples/esp32-bme280-json.ino) emet per USB les lectures reals de temperatura i pressió en format JSON, i calcula una altitud baromètrica orientativa. Abans de carregar-lo cal instal·lar les llibreries Adafruit BME280 i Adafruit Unified Sensor, verificar els pins I2C de la placa i calibrar la pressió de referència al nivell del mar. El codi no incorpora GPS ni transmissor de ràdio: la publicació MQTT la fa el navegador, amb connexió WSS configurada per l'usuari.

## Protocol de dades per a l'ESP32

Enviar **una línia JSON per lectura**, finalitzada amb \n, a 115200 bauds (o 9600, seleccionat a la web):

```json
{"t":0,"temp":23.1,"p":1012.4,"h":83.2,"lat":41.582,"lon":1.620}
```

Camp | Interpretació
---|---
`t` | Segons des de l'inici de la missió; opcional
`temp` | Temperatura, °C; obligatori
`p` | Pressió, hPa, o Pa si és superior a 2000; obligatori
`h` | Altitud en metres; opcional
`v` | Velocitat vertical en m/s; opcional (s'estima si falta)
`lat`, `lon` | Coordenades GPS; opcionals

Noms equivalents admesos: `temperatura`, `temperature`, `pressio`, `pressure`, `altitud`, `altitude`. Alternativament, es pot enviar una línia CSV ordenada com `t,temp,p,h,lat,lon,v` (sense capçalera).

**Important:** si no s'envia altitud, s'estima amb atmosfera estàndard (1013,25 hPa al nivell del mar); això no substitueix un calibratge real. El mapa de la demostració és esquemàtic i no geogràfic.

## MQTT (configuració manual)

1. Preparar un broker amb WSS i permisos d'accés; no usar dades sensibles en un broker públic.
2. Escriure l'URL WSS (p. ex., `wss://el-meu-broker.exemple.cat:port/mqtt`), el tema base (`cansat/anoia`) i, si escau, l'usuari i la contrasenya. Prem **Connectar MQTT**.
3. Per compartir les lectures locals, connecta l'ESP32, inicia l'enregistrament i prem **Publicar telemetria per MQTT**. La transmissió és explícita i s'atura amb el botó.
4. Per observar-les des d'un altre ordinador, obre **Missions en directe**, connecta't al mateix broker i selecciona el centre.

Temes escoltats / publicats: `cansat/anoia/vallbona/telemetry` i `cansat/anoia/escola-pia/telemetry`. Càrrega útil JSON com la mostrada més amunt.

## Seguretat i límits

- L'HTML es pot consultar per Internet, però **GitHub Pages no actua com a broker MQTT**: només és un allotjament estàtic.
- Publicar lectures a Internet necessita un broker configurat i accessible per WSS. Aquest repositori no inclou ni desplega cap servidor de telemetria.
- No hi ha proves encara amb una placa ESP32 ni amb un broker MQTT real de l'equip; cal validar la configuració, la velocitat de transmissió, la reconnexió i la interpretació dels sensors.
- Els fitxers HTML estan basats en una demostració prèvia. Les dades predeterminades de les missions són **fictícies**.
- La llibreria MQTT.js es carrega des de Cloudflare CDN (versió 5.10.4). La simulació i les lectures per USB poden funcionar sense el broker.

## Fitxers

- `index.html`: demostració original amb gràfics i simulacions.
- `telemetry.js`: ampliació independent amb Web Serial, MQTT WSS i IndexedDB.

Projecte educatiu de Mentoria 4.0 i de col·laboració entre centres de l'Anoia.

# Golf GPS

Página web instalable que muestra en vivo las yardas desde tu ubicación hasta el frente, el centro y el fondo del green, y hasta cada búnker, en las canchas Santa Martina (Lo Barnechea), Club de Golf Mapocho (Pudahuel), Sport Francés (Vitacura) y Prince of Wales Country Club (La Reina).

- La primera vez descarga el mapa de la cancha desde OpenStreetMap y lo guarda en el teléfono. Después funciona sin señal.
- Eliges la cancha arriba; si estás en la otra cancha, el GPS cambia solo (salvo que la hayas elegido a mano). `?cancha=mapocho` en el link abre el Mapocho.
- Detecta solo en qué hoyo estás (botón **Auto**), o eliges el hoyo con las flechas.
- Toca el mapa para medir hasta un punto y de ese punto al green.
- `#hoyo-5` al final del link abre directo en el hoyo 5.
- Los mapas están en `courses/`. La GitHub Action **Bajar mapa de las canchas** los actualiza desde OpenStreetMap (pestaña Actions → Run workflow).
- Tu ubicación se usa solo dentro del teléfono: no se envía a ninguna parte.

## Publicar con GitHub Pages
Settings → Pages → Source: *Deploy from a branch* → Branch: `main`, carpeta `/ (root)` → Save.
Queda en `https://moussasakerabarza-dotcom.github.io/golf-gps/`.

## Instalar en el celular
Abre el link en Chrome → menú ⋮ → **Agregar a pantalla principal** (o **Instalar app**). Permite la ubicación cuando la pida.

Datos del mapa © colaboradores de OpenStreetMap (ODbL).

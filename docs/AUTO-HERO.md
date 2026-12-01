# Portada interactiva

La portada principal usa el recorrido del auto. También está disponible en `/?v=auto`. Las variantes anteriores se abren con `/?v=a` y `/?v=b`. El recorrido usa el desplazamiento de la página y un escenario fijo durante ocho tramos. Los botones de los puntos permiten ir directamente al servicio. Con movimiento reducido o JavaScript desactivado se conserva la ilustración y la lista de enlaces.

## Imagen

Entrega un archivo `public/media/hero/auto.webp` o `auto.avif`. Si existen ambos se usa AVIF. El plano debe ser 16:9, idealmente 1600 × 900, con el vehículo completo, ambas ruedas y espacio alrededor. La ilustración actual mira a la derecha. Usa perfil o tres cuartos y fondo transparente o liso oscuro. El objetivo para la versión móvil es 150 KB.

Con la imagen nueva, ajusta `hotspot` y `camara` por servicio en `src/content/site.ts`. Cada punto usa porcentajes horizontales y verticales del plano. La cámara se escala desde ese punto y lo desplaza hacia las coordenadas de encuadre. Verifica los puntos a 360 px y en escritorio. Un nuevo despliegue detecta el archivo automáticamente.

## Contenido

La lista del ERP respalda los ejemplos de mecánica, GLP, pintura, tornería y grúa. El catálogo público respalda las familias de repuestos. La tarjeta de grúa resume el flujo de coordinación y no muestra rutas históricas de clientes.

La referencia conceptual fue Veyra Interactive Car de Amir Mušić. La ilustración, la interfaz y la implementación de Sefting son originales. [Proyecto de referencia](https://github.com/amirmushichge/veyra-interactive-car)

# Viaja Alerta · Continuidad

React/Vite consume /api del mismo origen. Node sirve dist y consulta Neon mediante pg.
Render utiliza sus variables de entorno. El desarrollo carga .env y .env.local.
Los cuatro JSON describen 14 tablas, columnas, restricciones e índices, sin registros.
modules.description se proyecta como desc. situations.module_id referencia modules.id.
situation_options usa PK (situation_id, option_index), FK con cascada e índice único de la PK.
El esquema consultado en Neon coincide en dos puntos: falta youtube_url y existe CHECK 0..7.
El 19 de noviembre, /api/health en Render respondió con el contrato del backend histórico de archivo JSON.
La versión PostgreSQL local ejecuta SELECT 1 y añade database=connected. Falta verificar el commit en Render.
El cliente reconoce respuestas inválidas, indica el estado del guardado y permite reintentar sin borrar la edición.
Archivos: scripts/dev.mjs, scripts/start.mjs, package.json, .env.example, README.md, src/store.ts, main.tsx y admin.tsx.
Verificación inicial: Git limpio, metadatos consultados con BEGIN READ ONLY, /api/state público disponible.
src/learn.tsx muestra modules.description bajo el nombre durante el cuestionario, al terminar y en módulos vacíos.
Validación estática: la API ya devuelve description como desc y el componente usa el módulo seleccionado.
El panel añade y quita decisiones y permite elegir una segura. El alumno recorre todas por índice.
El backend valida los cambios, conserva cuestionarios anteriores y actualiza las opciones en una transacción.
El guardado comprueba la versión del contenido para detectar ediciones concurrentes y evita reescribir recursos sin cambios.
Archivos: src/admin.tsx, src/store.ts, server/pg-{core,state,admin-sync,educational-admin}.mjs.
El enlace opcional se valida en cliente y API con shared/youtube.mjs (+ declaración TS).
Se guarda como URL de inserción canónica o NULL, y se muestra entre la pregunta y las decisiones.
Los clientes anteriores pueden omitirlo sin borrar un video guardado.
server/migrations/20261119_01_situations.sql añade youtube_url text nullable y amplía el CHECK de opción.
Incluye verificaciones, conserva registros, claves e índices y detecta restricciones distintas de las esperadas.
Probar primero en una rama de desarrollo. En producción la migración y el despliegue siguen pendientes de autorización.
La captura del servicio Render muestra las variables que consume la API. Sus valores permanecieron ocultos.
El cliente comprueba el contrato PostgreSQL de /api/health al iniciar para detectar el backend anterior.
Los guardados actualizan en lote las opciones y omiten los roles y reportes que no cambiaron.

## Verificación y entrega
- npm run build: TypeScript y Vite correctos.
- Migración repetida en PostgreSQL 18 local con las 14 tablas reconstruidas desde los JSON: conserva datos anteriores.
- scripts/test-educational-api.mjs prueba CRUD HTTP, dos situaciones, diez decisiones, índice correcto, reinicio real,
  video opcional/editado/eliminado, rechazo de URLs, validación, rollback, sesión y edición desactualizada.
- Edge a 390 px: crear y editar desde el panel, recuperar tras recarga, tres decisiones, respuesta correcta,
  video sobre las opciones, error simulado de API y reintento con el borrador intacto. Datos de prueba locales.
- En Neon se verificaron metadatos de solo lectura. En Render se comprobaron los endpoints públicos.
- Siguiente paso: verificar el commit y el comando de inicio del Web Service, preservar cualquier dato exclusivo de la
  versión anterior y probar la migración en una rama de desarrollo de Neon. Producción requiere autorización.

## Revisión final para carga manual en GitHub
Los cuatro JSON, la migración y el CRUD educativo coinciden. Solo se requieren situations.youtube_url (text nullable) y el CHECK option_index >= 0.
La API activa usa pg con DATABASE_URL. El código y las pruebas previas siguen vigentes. Queda aplicar el SQL manualmente en Neon, subir todos los cambios del proyecto y comprobar el sitio.

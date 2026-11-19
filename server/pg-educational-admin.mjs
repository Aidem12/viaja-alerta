
import { youtubeEmbedUrl } from '../shared/youtube.mjs';
import { isDeepStrictEqual } from 'node:util';
import { loadEducationalContent, contentVersion } from './pg-state.mjs';
import { pool } from './db.mjs';

// ============================================================
// Utilidades de validación
// ============================================================

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function required(value, name, min, max) {
  if (typeof value !== 'string') {
    fail(`Campo inválido: ${name}`);
  }

  const text = value.trim();

  if (text.length < min || text.length > max) {
    fail(`Campo inválido: ${name}`);
  }

  return text;
}

function optional(value, name, max) {
  if (value == null) {
    return '';
  }

  if (typeof value !== 'string' || value.length > max) {
    fail(`Campo inválido: ${name}`);
  }

  return value.trim();
}

function validList(value, name, max = Infinity) {
  if (!Array.isArray(value) || value.length > max) {
    fail(`Lista inválida: ${name}`);
  }

  return value;
}

function uniqueIds(items, name) {
  const ids = items.map(item => item.id);

  if (new Set(ids).size !== ids.length) {
    fail(`Identificadores duplicados: ${name}`);
  }
}

// ============================================================
// Sincronización del contenido educativo
//
// Sin externalClient:
//   Administra su propia transacción.
//
// Con externalClient:
//   Participa en una transacción externa.
//   La función llamadora controla COMMIT y ROLLBACK.
// ============================================================

export async function syncEducationalContent(
  admin,
  payload,
  externalClient = null
) {
  // ----------------------------------------------------------
  // 1. Validar permisos y entrada
  // ----------------------------------------------------------

  if (admin?.role !== 'admin') {
    fail('Acceso restringido a administración.', 403);
  }

  if (!payload || typeof payload !== 'object') {
    fail('Datos inválidos.');
  }

  // ----------------------------------------------------------
  // 2. Validar configuración general
  // ----------------------------------------------------------

  const site = {
    heroTitle: required(
      payload.site?.heroTitle,
      'título',
      1,
      220
    ),
    heroText: required(
      payload.site?.heroText,
      'descripción',
      1,
      1000
    )
  };

  // ----------------------------------------------------------
  // 3. Validar módulos
  // ----------------------------------------------------------

  const modules = validList(
    payload.modules,
    'módulos',
    40
  ).map(m => ({
    id: required(m?.id, 'id', 1, 70),
    tag: required(m?.tag, 'etiqueta', 1, 70),
    title: required(m?.title, 'título', 1, 140),
    desc: required(m?.desc, 'descripción', 1, 500)
  }));

  // ----------------------------------------------------------
  // 4. Validar situaciones y opciones
  // ----------------------------------------------------------

  const situations = validList(
    payload.situations,
    'situaciones',
    150
  ).map(s => ({
    id: required(s?.id, 'id', 1, 70),
    moduleId: required(
      s?.moduleId,
      'módulo',
      1,
      70
    ),
    where: required(
      s?.where,
      'lugar',
      1,
      150
    ),
    img: optional(
      s?.img,
      'imagen',
      2000
    ),
    q: required(
      s?.q,
      'pregunta',
      1,
      700
    ),

    youtubeUrl: s.youtubeUrl,
    opts: validList(
      s?.opts,
      'opciones',
      32768 // option_index es smallint y comienza en cero.
    ).map(o => ({
      text: required(
        o?.text,
        'opción',
        1,
        600
      ),
      good: o?.good === true,
      consequence: required(
        o?.consequence,
        'consecuencia',
        1,
        2000
      ),
      feedback: required(
        o?.feedback,
        'retroalimentación',
        1,
        2000
      )
    }))
  }));

  // ----------------------------------------------------------
  // 5. Validar recomendaciones
  // ----------------------------------------------------------

  const tips = validList(
    payload.tips,
    'recomendaciones',
    100
  ).map(t => ({
    id: required(t?.id, 'id', 1, 70),
    moment: required(
      t?.moment,
      'momento',
      1,
      100
    ),
    title: required(
      t?.title,
      'título',
      1,
      150
    ),
    text: required(
      t?.text,
      'texto',
      1,
      1000
    ),
    img: optional(
      t?.img,
      'imagen',
      2000
    )
  }));

  // ----------------------------------------------------------
  // 6. Validar identificadores y relaciones
  // ----------------------------------------------------------

  uniqueIds(modules, 'módulos');
  uniqueIds(situations, 'situaciones');
  uniqueIds(tips, 'recomendaciones');

  const moduleIds = new Set(
    modules.map(m => m.id)
  );

  if (
    situations.some(
      s => !moduleIds.has(s.moduleId)
    )
  ) {
    fail(
      'Situaciones con módulos inexistentes.'
    );
  }

  // ----------------------------------------------------------
  // 7. Preparar transacción PostgreSQL
  // ----------------------------------------------------------

  const ownsTransaction = externalClient === null;

  const client = externalClient ?? await pool.connect();

  try {
    if (ownsTransaction) {
      await client.query('BEGIN');
    }

    // Serializar las sincronizaciones administrativas.
    // Si hay una transacción externa, esta debe estar
    // iniciada antes de llamar a esta función.
    await client.query(
      'SELECT pg_advisory_xact_lock(20261111)'
    );

    // --------------------------------------------------------
    // 8. Consultar registros existentes
    //
    // Las consultas son secuenciales para evitar ejecutar
    // varias operaciones simultáneas sobre el mismo client.
    // --------------------------------------------------------

    const previous = await loadEducationalContent(client);
    if (payload.contentVersion != null && payload.contentVersion !== contentVersion(previous)) {
      fail('Otro administrador modificó el contenido. Recarga la página antes de volver a editar.', 409);
    }
    function indexById(items) {
      return new Map(items.map(item => [item.id, item]));
    }
    const oldModules = indexById(previous.modules);
    const oldSituations = indexById(previous.situations);
    const oldTips = indexById(previous.tips);
    for (const [old, submitted] of [[oldModules, modules], [oldSituations, situations], [oldTips, tips]]) {
      const supplied = indexById(submitted);
      if ([...old.keys()].some(id => !supplied.has(id))) {
        fail('Actualiza la página o utiliza el botón de eliminación del recurso.');
      }
    }
    for (const situation of situations) {
      const old = oldSituations.get(situation.id);
      // Los clientes anteriores omiten el campo. Un valor vacío explícito quita el video.
      if (situation.youtubeUrl === undefined) {
        situation.youtubeUrl = old?.youtubeUrl ?? null;
      } else if (situation.youtubeUrl === null || situation.youtubeUrl === '') {
        situation.youtubeUrl = null;
      } else {
        situation.youtubeUrl = youtubeEmbedUrl(situation.youtubeUrl);
        if (!situation.youtubeUrl) fail('Introduce un enlace válido de YouTube.');
      }
      if (isDeepStrictEqual(situation.opts, old?.opts)) continue;
      if (!situation.opts.length || situation.opts.filter(option => option.good).length !== 1) {
        fail('Cada situación debe incluir decisiones y una sola decisión segura.');
      }
    }

    // --------------------------------------------------------
    // 10. Actualizar configuración general
    // --------------------------------------------------------

    await client.query(
      `INSERT INTO site_settings (
         id,
         hero_title,
         hero_text
       )
       VALUES (1, $1, $2)
       ON CONFLICT (id)
       DO UPDATE SET
         hero_title = EXCLUDED.hero_title,
         hero_text = EXCLUDED.hero_text`,
      [
        site.heroTitle,
        site.heroText
      ]
    );

    // --------------------------------------------------------
    // 11. Crear o actualizar módulos
    // --------------------------------------------------------

    for (const module of modules) {
      if (isDeepStrictEqual(oldModules.get(module.id), module)) continue;
      await client.query(
        `INSERT INTO modules (
           id,
           tag,
           title,
           description
         )
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id)
         DO UPDATE SET
           tag = EXCLUDED.tag,
           title = EXCLUDED.title,
           description = EXCLUDED.description`,
        [
          module.id,
          module.tag,
          module.title,
          module.desc
        ]
      );
    }

    // --------------------------------------------------------
    // 12. Crear o actualizar situaciones y opciones
    // --------------------------------------------------------

    for (const situation of situations) {
      if (isDeepStrictEqual(oldSituations.get(situation.id), situation)) continue;
      await client.query(
        `INSERT INTO situations (
           id,
           module_id,
           location,
           image_url,
           question,
           youtube_url
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id)
         DO UPDATE SET
           module_id = EXCLUDED.module_id,
           location = EXCLUDED.location,
           image_url = EXCLUDED.image_url,
           question = EXCLUDED.question,
           youtube_url = EXCLUDED.youtube_url`,
        [
          situation.id,
          situation.moduleId,
          situation.where,
          situation.img,
          situation.q,
          situation.youtubeUrl
        ]
      );

      if (isDeepStrictEqual(oldSituations.get(situation.id)?.opts, situation.opts)) continue;
      await client.query(
        'DELETE FROM situation_options WHERE situation_id = $1 AND option_index >= $2',
        [situation.id, situation.opts.length]
      );
      await client.query(
        `INSERT INTO situation_options
           (situation_id, option_index, option_text, is_correct, consequence, feedback)
         SELECT $1, (position - 1)::smallint, item->>'text', (item->>'good')::boolean,
                item->>'consequence', item->>'feedback'
         FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS options(item, position)
         ON CONFLICT (situation_id, option_index) DO UPDATE SET
           option_text = EXCLUDED.option_text,
           is_correct = EXCLUDED.is_correct,
           consequence = EXCLUDED.consequence,
           feedback = EXCLUDED.feedback`,
        [situation.id, JSON.stringify(situation.opts)]
      );
    }

    // --------------------------------------------------------
    // 13. Crear o actualizar recomendaciones
    // --------------------------------------------------------

    for (const tip of tips) {
      if (isDeepStrictEqual(oldTips.get(tip.id), tip)) continue;
      await client.query(
        `INSERT INTO tips (
           id,
           moment,
           title,
           body,
           image_url
         )
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id)
         DO UPDATE SET
           moment = EXCLUDED.moment,
           title = EXCLUDED.title,
           body = EXCLUDED.body,
           image_url = EXCLUDED.image_url`,
        [
          tip.id,
          tip.moment,
          tip.title,
          tip.text,
          tip.img
        ]
      );
    }

    // --------------------------------------------------------
    // 14. Confirmar cambios
    // --------------------------------------------------------

    if (ownsTransaction) {
      await client.query('COMMIT');
    }

    return {
      site,
      modules,
      situations,
      tips
    };

  } catch (error) {
    // --------------------------------------------------------
    // 15. Revertir cambios ante errores
    // --------------------------------------------------------

    if (ownsTransaction) {
      await client.query('ROLLBACK');
    }

    throw error;

  } finally {
    // --------------------------------------------------------
    // 16. Liberar conexión si pertenece a esta función
    // --------------------------------------------------------

    if (ownsTransaction) {
      client.release();
    }
  }
}

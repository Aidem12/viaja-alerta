
import { createHash } from 'node:crypto';
import { pool } from './db.mjs';

export function contentVersion(content) {
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

export async function loadEducationalContent(db = pool) {
  const siteResult = await db.query('SELECT * FROM site_settings WHERE id = 1');
  const modulesResult = await db.query('SELECT * FROM modules ORDER BY id');
  const situationsResult = await db.query(
    `SELECT s.*, COALESCE(options.items, '[]') AS options
     FROM situations s
     LEFT JOIN (
       SELECT situation_id, json_agg(o ORDER BY option_index) AS items
       FROM situation_options o GROUP BY situation_id
     ) options ON options.situation_id = s.id
     ORDER BY s.id`
  );
  const tipsResult = await db.query('SELECT * FROM tips ORDER BY id');

  const siteRow = siteResult.rows[0];

  if (!siteRow) {
    throw new Error(
      'No se encontró la configuración inicial en Neon.'
    );
  }

  const site = {
    heroTitle: siteRow.hero_title,
    heroText: siteRow.hero_text
  };

  const modules = modulesResult.rows.map(m => ({
    id: m.id,
    tag: m.tag,
    title: m.title,
    desc: m.description
  }));

  const situations = situationsResult.rows.map(s => ({
    id: s.id,
    moduleId: s.module_id,
    where: s.location,
    img: s.image_url,
    q: s.question,
    youtubeUrl: s.youtube_url ?? null,
    opts: s.options
      .map(o => ({
        text: o.option_text,
        good: o.is_correct,
        consequence: o.consequence,
        feedback: o.feedback
      }))
  }));

  const tips = tipsResult.rows.map(t => ({
    id: t.id,
    moment: t.moment,
    title: t.title,
    text: t.body,
    img: t.image_url
  }));

  return { site, modules, situations, tips };
}

import { html } from './page.mjs';

const version = 'beta-2026-12-26';
const quizVersion = 1;
const quizLength = 20;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const error = (message, status = 400) => json({ error: message }, status);
const clip = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const dayAt = timestamp => Math.floor((timestamp + 9 * 3600000) / 86400000);
const unlocked = profile => Math.max(1, Math.min(7, 1 + dayAt(Date.now()) - dayAt(profile.started_at)));
const friendQuestions = [
  '私らしいと思った具体的な場面を一つ教えて。',
  '私が自分では気づいていなさそうな一面は？ そう思った場面も教えて。',
  '私のことを初めて知る人に、どんなエピソードを紹介したい？'
];

async function handle(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    return new Response(html, { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'self'"
    } });
  }
  const uid = request.headers.get('oai-authenticated-user-id');
  if (!uid) return error('ChatGPTでログインしてください。', 401);
  const db = env.DB;
  if (!db) return error('保存サービスに接続できません。', 503);
  const write = request.method === 'POST';
  if (write && request.headers.get('origin') !== url.origin) return error('この操作を許可できません。', 403);
  let input = {};
  if (write) {
    const raw = await request.text();
    if (raw.length > 20000) return error('入力が長すぎます。', 413);
    try { input = JSON.parse(raw); } catch { return error('入力を読み込めませんでした。'); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return error('入力を読み込めませんでした。');
  }
  const sql = (query, ...values) => db.prepare(query).bind(...values);
  const path = url.pathname.slice(5);
  const linkMatch = /^(friend|share)\/([0-9a-f-]{36})$/.exec(path);
  if (linkMatch) {
    const [, kind, id] = linkMatch;
    const link = await sql('SELECT * FROM links WHERE id=? AND kind=?', id, kind).first();
    if (!link) return error('このリンクは無効か、共有が終了しています。', 404);
    const body = JSON.parse(link.body);
    if (!write) return json({ ...body, own: link.owner === uid, ...(kind === 'friend' ? {
      replied: !!await sql('SELECT 1 FROM friend_answers WHERE link_id=? AND author=?', id, uid).first()
    } : {}) });
    if (kind === 'friend' && input.withdraw === true) {
      await sql('DELETE FROM friend_answers WHERE link_id=? AND author=?', id, uid).run();
      return json({ ok: true });
    }
    if (kind !== 'friend' || link.owner === uid || input.consent !== true || !clip(input.note, 1400)) return error('回答と同意を確認してください。');
    await sql('INSERT INTO friend_answers SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM links WHERE id=?) ON CONFLICT(link_id,author) DO UPDATE SET note=excluded.note, consent=excluded.consent', id, uid, clip(input.note, 1400), version, id).run();
    return json({ ok: true });
  }

  const profile = await sql('SELECT name, started_at, consent, sns FROM profiles WHERE owner=?', uid).first();
  if (path === 'state' && !write) {
    if (!profile) return json({ profile: null });
    const [answers, links, friends] = await Promise.all([
      sql('SELECT day,body FROM answers WHERE owner=? ORDER BY day', uid).all(),
      sql('SELECT id,kind,body FROM links WHERE owner=? ORDER BY created_at DESC', uid).all(),
      sql('SELECT f.note, l.id AS invite_id, l.body FROM friend_answers f JOIN links l ON f.link_id=l.id WHERE l.owner=?', uid).all()
    ]);
    return json({ profile, unlocked: unlocked(profile), answers: answers.results.filter(row => row.day > 0).map(row => ({ day: row.day, ...JSON.parse(row.body) })), drafts: answers.results.filter(row => row.day < 0).map(row => ({ day: -row.day, ...JSON.parse(row.body) })), links: links.results.map(row => ({ ...row, body: JSON.parse(row.body) })), friends: friends.results.map(row => ({ note: row.note, question: JSON.parse(row.body).question })) });
  }
  if (path === 'start' && write) {
    const name = clip(input.name, 40);
    if (!name || input.consent !== true) return error('表示名を入力し、利用規約とデータの扱いに同意してください。');
    await sql('INSERT INTO profiles(owner,name,started_at,consent) VALUES(?,?,?,?) ON CONFLICT(owner) DO NOTHING', uid, name, Date.now(), version).run();
    return json({ ok: true });
  }
  if (!profile) return error('先に参加登録してください。', 403);
  if (!write) return error('ページが見つかりません。', 404);
  if (path === 'quiz') {
    const { day, cursor, finish } = input;
    if (!Number.isInteger(day) || day < 1 || day > unlocked(profile)) return error('この日はまだ開いていません。');
    if (!Array.isArray(input.responses) || input.responses.length !== quizLength ||
        !input.responses.every(value => typeof value === 'string') ||
        !Number.isInteger(cursor) || cursor < 0 || cursor >= quizLength) {
      return error('質問の形式を読み込めませんでした。ページを開き直してください。');
    }
    const responses = input.responses.map(value => clip(value, 500));
    const quiz = { quizVersion, cursor, responses };
    const save = (key, body) => sql('INSERT INTO answers(owner,day,body) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM profiles WHERE owner=?) ON CONFLICT(owner,day) DO UPDATE SET body=excluded.body', uid, key, JSON.stringify(body), uid);
    if (finish !== true) {
      await save(-day, quiz).run();
      return json({ ok: true });
    }
    if (!responses[1]) return error('人物事典に残す出来事を一文で入力してください。');
    const prior = await sql('SELECT body FROM answers WHERE owner=? AND day=?', uid, day).first();
    const existing = prior ? JSON.parse(prior.body) : {};
    const body = { ...existing, ...quiz, what: responses[1], when: clip(responses[2], 70), note: responses[19] || responses[17] };
    await db.batch([save(day, body), sql('DELETE FROM answers WHERE owner=? AND day=?', uid, -day)]);
    return json({ ok: true });
  }
  if (path === 'answer') {
    const day = input.day;
    if (!Number.isInteger(day) || day < 1 || day > unlocked(profile)) return error('この日はまだ開いていません。');
    const previous = await sql('SELECT body FROM answers WHERE owner=? AND day=?', uid, day).first();
    const format = {
      ...(previous ? JSON.parse(previous.body) : {}),
      when: clip(input.when, 70), what: clip(input.what, 500), note: clip(input.note, 1800),
      depth: input.depth === 'deep' ? 'deep' : 'light', chapter: clip(input.chapter, 800)
    };
    if (!format.what) return error('出来事を一文で入力してください。');
    await sql('INSERT INTO answers(owner,day,body) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM profiles WHERE owner=?) ON CONFLICT(owner,day) DO UPDATE SET body=excluded.body', uid, day, JSON.stringify(format), uid).run();
    return json({ ok: true });
  }
  if (path === 'sns') {
    const bio = clip(input.bio, 1200);
    let address = clip(input.url, 300);
    if (address) {
      try { address = new URL(address).href; if (!address.startsWith('https://')) throw new Error(); }
      catch { return error('https://から始まるプロフィールURLを入力してください。'); }
    }
    await sql('UPDATE profiles SET sns=? WHERE owner=?', JSON.stringify({ url: address, bio }), uid).run();
    return json({ ok: true });
  }
  if (path === 'links') {
    if (input.kind !== 'share' && input.kind !== 'friend') return error('共有の種類を確認してください。');
    const body = {};
    if (input.kind === 'friend') {
      if (unlocked(profile) < 4) return error('友人への質問は4日目に開きます。');
      body.question = friendQuestions[input.question];
      if (typeof body.question !== 'string') return error('質問を選んでください。');
    } else {
      const items = Array.isArray(input.items) ? input.items.map(line => clip(line, 240)).filter(Boolean) : [];
      if (!items.length || items.length > 8) return error('共有する文章を1〜8件選んでください。');
      const rows = await sql('SELECT body FROM answers WHERE owner=? AND day>0', uid).all();
      const sources = rows.results.flatMap(row => Object.values(JSON.parse(row.body)).flat());
      if (!items.every(item => sources.some(source => typeof source === 'string' && source.includes(item)))) {
        return error('保存した回答から切り取ってください。');
      }
      body.items = items;
    }
    body.label = input.includeName === true ? profile.name : '';
    const id = crypto.randomUUID();
    await sql('INSERT INTO links SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM profiles WHERE owner=?)', id, uid, input.kind, JSON.stringify(body), Date.now(), uid).run();
    return json({ id });
  }
  if (path === 'revoke') {
    await db.batch([
      sql('DELETE FROM friend_answers WHERE link_id IN (SELECT id FROM links WHERE owner=? AND id=?)', uid, clip(input.id, 36)),
      sql('DELETE FROM links WHERE owner=? AND id=?', uid, clip(input.id, 36))
    ]);
    return json({ ok: true });
  }
  if (path === 'delete') {
    await db.batch([
      sql('DELETE FROM friend_answers WHERE author=? OR link_id IN (SELECT id FROM links WHERE owner=?)', uid, uid),
      sql('DELETE FROM links WHERE owner=?', uid),
      sql('DELETE FROM answers WHERE owner=?', uid),
      sql('DELETE FROM profiles WHERE owner=?', uid)
    ]);
    return json({ ok: true });
  }
  return error('ページが見つかりません。', 404);
}

export default { async fetch(request, env) {
  try { return await handle(request, env); }
  catch (failure) { console.error(failure?.name || 'Error'); return error('保存先に接続できませんでした。時間をおいてもう一度試してください。', 500); }
} };

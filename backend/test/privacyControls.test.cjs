const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { redactMessages } = require('../src/services/aiInputPrivacy');

test('AI removes identity and contact fields without mutating input', () => {
  const input = [{ name: 'Student', role: 'user', content: 'test@example.com +84 912 345 678 CCCD: 012345678912' },
    { role: 'user', content: [{ type: 'text', text: 'https://example.org/q?token=secret#hash' }] }];
  const result = redactMessages(input);
  assert.deepEqual(result[0], { role: 'user', content: '[email] [điện thoại] [giấy tờ]' });
  assert.equal(result[1].content[0].text, 'https://example.org/q');
  assert.equal(input[0].name, 'Student');
});

test('review queue requires admin.super even for legacy admin accounts', async t => {
  const db = require('../src/config/database');
  t.mock.method(db, 'query', async (_, [id]) => ({
    rows: [{ role_code: 'admin', permission_code: id === 92 ? 'admin.super' : 'users.manage' }],
  }));
  const router = require('../src/routes/privacy');
  const index = router.stack.findIndex(x => x.route?.path === '/review');
  const guard = router.stack[index - 1].handle;
  for (const [id, expected] of [[91, 403], [92, 200]]) {
    let status;
    await guard({ user: { id, role: 'admin' } }, {
      status(code) { status = code; return this; }, json() {},
    }, () => { status = 200; });
    assert.equal(status, expected);
  }
});

// Optional in-memory PostgreSQL. Set NODE_PATH to a directory containing @electric-sql/pglite.
let PGlite;
try { ({ PGlite } = require('@electric-sql/pglite')); } catch (err) {
  if (err.code !== 'MODULE_NOT_FOUND') throw err;
}
test('privacy endpoints on isolated PostgreSQL', { skip: !PGlite }, async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = require('../src/config/database');
  t.mock.method(db, 'query', (sql, args) => pg.query(sql, args));
  const router = require('../src/routes/privacy');
  const { visibleProfile } = require('../src/middleware/profilePrivacy');
  const Post = require('../src/models/Post');
  await pg.exec(`
    CREATE TABLE users(id serial primary key, username text, full_name text, email text, bio text,
      phone text, study_goal text, target_score int, avatar text, avatar_url text, created_at timestamp,
      terms_version text, privacy_version text, terms_accepted_at timestamp, is_active boolean default true,
      role text, is_vip boolean, password text);
    INSERT INTO users(full_name,email,password) VALUES ('Private','a@example.org','secret'),('Second','b@example.org','secret');
    CREATE TABLE forum_blocks(blocker_id int,blocked_id int);
    CREATE TABLE exam_attempts(user_id int, exam_id int,status text,start_time timestamp,end_time timestamp,total_score int);
    CREATE TABLE posts(id serial primary key, user_id int,content text,created_at timestamp, updated_at timestamp,
      image_url text, post_type text, is_official boolean, moderation_status text);
    INSERT INTO posts(user_id,content,moderation_status) VALUES (1,'one','approved'),(2,'two','pending');
    CREATE TABLE post_comments(id serial primary key, post_id int,user_id int,content text,created_at timestamp,parent_id int,reply_to_user_id int);
    CREATE TABLE post_likes(id serial primary key, post_id int,user_id int);
    CREATE TABLE comment_likes(id serial primary key, comment_id int,user_id int);`);
  const migration = fs.readFileSync(path.resolve(__dirname, '../../database/migrations/20261217_privacy.sql'), 'utf8');
  await pg.exec(migration);
  await pg.exec(migration);
  async function call(method, url, body, id = 1) {
    const route = router.stack.find(x => x.route?.path === url && x.route.methods[method]);
    const req = { user: id ? { id } : undefined, body, params: { id: '1' } };
    const res = { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; },
      json(data) { this.data = data; }, attachment() { return this; }, end() {} };
    if (url === 'visibility') await visibleProfile(req, res, () => { res.visible = true; });
    else await route.route.stack.at(-1).handle(req, res);
    assert.ok(res.statusCode < 500, url);
    return res;
  }
  assert.equal((await call('get','visibility',null,2)).statusCode,404);
  assert.ok((await call('get','visibility')).visible);
  await call('put','/profile',{visible:true});
  assert.ok((await call('get','visibility',null,2)).visible);
  await pg.exec('INSERT INTO forum_blocks VALUES (2,1)');
  assert.equal((await call('get','visibility',null,2)).statusCode,404);
  await call('put','/profile',{visible:false,under16:true});
  assert.equal((await call('put','/profile',{visible:true})).data.profile_public,false);
  const posts = await Post.getAll(10,0,2);
  assert.equal(posts.length,1);
  assert.equal(posts[0].author_name,'Học viên');
  assert.ok(!('author_email' in posts[0]));
  assert.equal(await Post.getById(2),undefined);
  await Post.addComment(1,1,'hello',null,1);
  assert.equal((await Post.getComments(1,2))[0].reply_to_user_name,'Học viên');
  const cookie = { browserId: '92513e3d-5a82-4fbd-b2d0-45c83a7b5ae1', version:'2026-12-17', allowed:false };
  assert.equal((await call('post','/cookies',{...cookie,allowed:'false'})).statusCode,400);
  await call('post','/cookies',cookie,null);
  await call('post','/cookies',cookie);
  assert.equal((await call('post','/deletion',{})).statusCode,400);
  for (let i=0;i<2;i++) await call('post','/deletion',{confirm:'DELETE'});
  assert.equal((await call('get','/review')).data.length,1);
  await call('patch','/review/:id',{status:'reviewing'},2);
  await call('delete','/deletion',null,2);
  assert.equal((await call('get','/me')).data.deletion,'reviewing');
  await call('delete','/deletion');
  assert.equal((await call('patch','/review/:id',{status:'declined'},2)).statusCode,409);
  const data = (await call('get','/export',{user_id:2})).data;
  assert.equal(data.account.id,1);
  assert.ok(!('password' in data.account));
  assert.equal(data.posts.length,1);
  assert.equal(data.cookies.length,1);
  assert.equal(data.deletionRequests[0].status,'cancelled');
});

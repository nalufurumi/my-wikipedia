CREATE TABLE profiles (owner TEXT PRIMARY KEY, name TEXT NOT NULL, started_at INTEGER NOT NULL, consent TEXT NOT NULL, sns TEXT NOT NULL DEFAULT '');
CREATE TABLE answers (owner TEXT NOT NULL, day INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (owner, day));
CREATE TABLE links (id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX links_owner ON links(owner);
CREATE TABLE friend_answers (link_id TEXT NOT NULL, author TEXT NOT NULL, note TEXT NOT NULL, consent TEXT NOT NULL, PRIMARY KEY (link_id, author));

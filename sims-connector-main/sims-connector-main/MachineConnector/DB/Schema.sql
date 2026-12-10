CREATE TABLE IF NOT EXISTS file_queue
(
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    file_path      TEXT NOT NULL UNIQUE,

    status         TEXT NOT NULL,

    retry_count    INTEGER NOT NULL DEFAULT 0,

    created_at     TEXT NOT NULL,

    uploaded_at    TEXT,

    last_retry_at  TEXT,

    last_error     TEXT
);

CREATE TABLE IF NOT EXISTS fct_result_queue
(
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    result_key    TEXT NOT NULL UNIQUE,
    payload       TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'PENDING',
    retry_count   INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    uploaded_at   TEXT,
    last_error    TEXT
);

CREATE INDEX IF NOT EXISTS idx_fct_result_queue_retry
    ON fct_result_queue(status, retry_count, created_at);

CREATE TABLE IF NOT EXISTS fct_file_cursors
(
    file_path    TEXT PRIMARY KEY,
    byte_offset  INTEGER NOT NULL,
    buffer_text  TEXT NOT NULL DEFAULT '',
    updated_at   TEXT NOT NULL
);

import os
import threading
import time

import psycopg2
from psycopg2 import pool

# Values come from environment variables on Render; the defaults keep the app
# working until the variables are set (then remove the hard-coded defaults).
DB_CONFIG = {
    "host": os.getenv("DB_HOST", "aws-1-ap-northeast-2.pooler.supabase.com"),
    "database": os.getenv("DB_NAME", "postgres"),
    "user": os.getenv("DB_USER", "postgres.dnclgwpfrergsdinlmmy"),
    "password": os.getenv("DB_PASSWORD", "priyam0708200"),
    "port": os.getenv("DB_PORT", "5432"),
    "connect_timeout": 10,
    "keepalives": 1,
    "keepalives_idle": 30,
    "keepalives_interval": 10,
    "keepalives_count": 3,
}

POOL_MIN = int(os.getenv("DB_POOL_MIN", "2"))  # connections kept open between requests
POOL_MAX = int(os.getenv("DB_POOL_MAX", "5"))
IDLE_PING_SECONDS = int(os.getenv("DB_IDLE_PING_SECONDS", "15"))

_pool = None
_pool_lock = threading.Lock()
_last_used = {}


def _get_pool():
    """Create the pool once. A failed first connect is not cached."""
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                _pool = pool.ThreadedConnectionPool(POOL_MIN, POOL_MAX, **DB_CONFIG)
    return _pool


class PooledConnection:
    """Behaves like a normal connection, but close() returns it to the pool."""

    def __init__(self, conn, owner):
        self._conn = conn
        self._owner = owner
        self._released = False

    def cursor(self, *args, **kwargs):
        return self._conn.cursor(*args, **kwargs)

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        if self._released:
            return
        self._released = True
        _last_used[self._conn] = time.time()
        if self._conn.closed:
            _last_used.pop(self._conn, None)
            self._owner.putconn(self._conn, close=True)
        else:
            self._owner.putconn(self._conn)  # rolls back any open transaction


def get_db():
    owner = _get_pool()
    for _ in range(2):
        try:
            conn = owner.getconn()
        except pool.PoolError:
            break  # pool exhausted -> fall back to a direct connection
        idle = time.time() - _last_used.get(conn, time.time())
        if idle > IDLE_PING_SECONDS:
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                conn.rollback()
            except psycopg2.Error:
                _last_used.pop(conn, None)
                owner.putconn(conn, close=True)
                continue  # stale connection dropped, try a fresh one
        return PooledConnection(conn, owner)
    return psycopg2.connect(**DB_CONFIG)
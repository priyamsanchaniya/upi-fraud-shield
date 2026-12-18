import psycopg2
from fastapi import APIRouter, HTTPException
from models import UserCreate, UserLogin
from passlib.context import CryptContext

from database import get_db

router = APIRouter()
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto", bcrypt__rounds=12)

@router.post("/register")
def register(user: UserCreate):
    conn = get_db()
    cur = conn.cursor()
    try:
        password_bytes = user.password.encode('utf-8')[:72]
        hashed = pwd_context.hash(password_bytes.decode('utf-8', errors='ignore'))
        cur.execute(
            "INSERT INTO users (name, email, password_hash, upi_id) VALUES (%s, %s, %s, %s) RETURNING id, name, email",
            (user.name, user.email, hashed, user.upi_id)
        )
        new_user = cur.fetchone()
        conn.commit()
        return {"message": "User registered successfully", "user": new_user}
    except psycopg2.Error as e:
        conn.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    finally:
        cur.close()
        conn.close()

@router.post("/login")
def login(user: UserLogin):
    try:
        conn = get_db()
    except psycopg2.OperationalError as e:
        raise HTTPException(status_code=503, detail=f"Database connection failed: {e!s}")
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM users WHERE email = %s", (user.email,))
        db_user = cur.fetchone()
        if not db_user:
            raise HTTPException(status_code=404, detail="User not found")
        password_bytes = user.password.encode('utf-8')[:72]
        if not pwd_context.verify(password_bytes.decode('utf-8', errors='ignore'), db_user[3]):
            raise HTTPException(status_code=400, detail="Wrong password")
        return {
            "message": "Login successful",
            "user_id": db_user[0],
            "name": db_user[1],
            "email": db_user[2]
        }
    finally:
        cur.close()
        conn.close()

@router.get("/user/{user_id}")
def get_user(user_id: int):
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, name, email, upi_id, created_at FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        return {
            "id": user[0],
            "name": user[1],
            "email": user[2],
            "upi_id": user[3],
            "created_at": user[4]
        }
    finally:
        cur.close()
        conn.close()
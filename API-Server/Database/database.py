from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

# DATABASE PATH
DATABASE_URL = "sqlite:///./data/app.db"

print("DATABASE:", DATABASE_URL)

# ENGINE
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False}
)

# SESSION
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

# BASE
Base = declarative_base()

# DB DEPENDENCY
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
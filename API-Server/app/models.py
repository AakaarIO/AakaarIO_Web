import os
from sqlmodel import create_engine, SQLModel
from dotenv import load_dotenv

load_dotenv()

# .env se URI uthayenge
database_url = os.getenv("DATABASE_URI")

# MySQL ke liye standard engine configuration
engine = create_engine(
    database_url,
    echo=False,
    pool_size=10,        # Connection pooling for better performance
    max_overflow=20      # Extra connections if needed
)
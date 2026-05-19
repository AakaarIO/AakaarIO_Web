import os
from sqlmodel import SQLModel, create_engine
from dotenv import load_dotenv

# Absolute imports from your app package
from app.models.user import User, Token, Prompts
from app.models.project import Project, GenerationJob, PromptRegistry

load_dotenv()

# Get your MySQL URI
DATABASE_URL = os.getenv("DATABASE_URI")

if not DATABASE_URL:
    print("❌ ERROR: DATABASE_URI is missing from your .env file.")
    exit(1)

# Initialize MySQL Engine
engine = create_engine(DATABASE_URL, echo=True)

def initialize_database():
    print("🚀 Initializing AakaarIO MySQL Database...")
    try:
        # This will look at all imported classes above and create tables
        SQLModel.metadata.create_all(engine)
        print("✅ Success! All tables created in MySQL.")
    except Exception as e:
        print(f"❌ Initialization Failed: {e}")

if __name__ == "__main__":
    initialize_database()
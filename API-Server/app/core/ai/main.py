import asyncio
import sys
# 👇 This line connects to the file above
from models import gemini_generate

def select_model():
    """Asks the user to pick a brain."""
    print("\n" + "="*40)
    print("   🧠  C O D E   G E N E R A T O R  🧠")
    print("="*40)
    print("1. Google Gemini (Fast)")
    print("2. Anthropic Claude (Smart)")
    print("="*40)

    while True:
        choice = input("👉 Select Model (1 or 2): ").strip()
        if choice == "1":
            print("\n🚀 Selected: GEMINI")
            return gemini_generate
        elif choice == "2":
            print("\n🧠 Selected: CLAUDE")
            print("comming soon")
        elif choice.lower() in ["exit", "quit"]:
            sys.exit()
        else:
            print("⚠️ Invalid choice.")

async def main():
    # 1. Choose the Brain
    active_brain = select_model()

    print("Type 'exit' to quit.\n")

    while True:
        user_input = input("\n[You]: ").strip()
        if user_input.lower() in ["exit", "quit"]:
            break
        if not user_input:
            continue

        print("...Generating...")

        # 2. Use the Brain
        result = await active_brain(user_input)

        # 3. Display Result
        print("\n--- JSON OUTPUT ---")
        print(result)

        print("\n--- EXTRACTED CODE ---")
        print(result.get("code"))
        print("-" * 30)

if __name__ == "__main__":
    asyncio.run(main())

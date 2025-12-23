import os

class DevGuardian:
    def __init__(self):
        # Dictionary of common mistakes and their solutions
        self.rules = {
            "git": {
                ".env": "CRITICAL: You are uploading a .env file! Add it to .gitignore to hide passwords.",
                "node_modules": "WARNING: node_modules detected. Add this to .gitignore to keep your repo light.",
            },
            "frontend": {
                "<style>": "TIP: Move inline CSS to a separate .css file for better organization.",
                "onclick=": "TIP: Avoid inline JavaScript (onclick). Use addEventListener in your JS file instead.",
                "border: ": "CSS: Ensure you are using a reset.css to avoid browser inconsistencies."
            },
            "backend": {
                "print(": "LOGGING: Use a logging library instead of print() for production backend code.",
                "eval(": "SECURITY: Never use eval(). It allows attackers to run malicious code.",
                "password =": "SECURITY: Never hardcode passwords. Use Environment Variables."
            }
        }

    def analyze_file(self, file_path):
        print(f"\n--- Analyzing: {file_path} ---")
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                content = f.read()
                found_issues = 0

                # Check against rules
                for category, checks in self.rules.items():
                    for trigger, advice in checks.items():
                        if trigger in content or trigger in file_path:
                            print(f"[{category.upper()}] {advice}")
                            found_issues += 1
                
                if found_issues == 0:
                    print("✅ No obvious mistakes found. Looking good!")
        except Exception as e:
            print(f"Error reading file: {e}")

# --- Execution ---
bot = DevGuardian()
filename = input("Enter the filename to check (e.g., index.html, app.py, .gitignore): ")

if os.path.exists(filename):
    bot.analyze_file(filename)
else:
    print("File not found! Please check the path.")
import os

# Added colors for a "Pro" feel in the terminal
class Colors:
    HEADER = '\033[95m'
    BLUE = '\033[94m'
    GREEN = '\033[92m'
    WARNING = '\033[93m'
    FAIL = '\033[91m'
    ENDC = '\033[0m'

class DevGuardian:
    def __init__(self):
        self.rules = {
            "Git Security": {
                ".env": "CRITICAL: Secrets leak! Use a .gitignore file.",
                "node_modules": "WARNING: Don't upload dependencies. Use package.json instead.",
            },
            "Web Frontend": {
                "<style>": "TIP: Externalize CSS for better caching.",
                "onclick=": "TIP: Use JS Event Listeners instead of inline HTML attributes.",
                "document.write": "SECURITY: document.write is unsafe. Use .innerHTML or .textContent."
            },
            "Backend Logic": {
                "print(": "LOGGING: Swap print() for the 'logging' module in production.",
                "eval(": "DANGER: 'eval' is a massive security hole!",
                "TODO:": "REMINDER: You have an unfinished task here."
            }
        }

    def scan_project(self):
        """Feature 1: Automatically scan all files in the current folder"""
        print(f"{Colors.HEADER}🔍 Starting Project Scan...{Colors.ENDC}")
        files = [f for f in os.listdir('.') if os.path.isfile(f) and f != 'bot.py']
        
        total_issues = 0
        for file in files:
            total_issues += self.analyze_file(file)
            
        # Feature 2: Final Summary Report
        print(f"\n{Colors.BLUE}--- Final Report ---{Colors.ENDC}")
        if total_issues == 0:
            print(f"{Colors.GREEN}⭐ Perfect score! Your code is clean.{Colors.ENDC}")
        else:
            print(f"{Colors.WARNING}⚠️ Found {total_issues} potential issues to fix.{Colors.ENDC}")

    def analyze_file(self, file_path):
        issues_in_file = 0
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                content = f.read()
                print(f"\n📄 Checking: {file_path}")
                
                for category, checks in self.rules.items():
                    for trigger, advice in checks.items():
                        if trigger in content:
                            print(f"  {Colors.FAIL}[{category}]{Colors.ENDC} {advice}")
                            issues_in_file += 1
                
                if issues_in_file == 0:
                    print(f"  {Colors.GREEN}✅ Clean{Colors.ENDC}")
        except:
            pass # Skip binary files like images
        return issues_in_file

# --- Execution ---
bot = DevGuardian()
import os

# Added colors for a "Pro" feel in the terminal
class Colors:
    HEADER = '\033[95m'
    BLUE = '\033[94m'
    GREEN = '\033[92m'
    WARNING = '\033[93m'
    FAIL = '\033[91m'
    ENDC = '\033[0m'

class DevGuardian:
    def __init__(self):
        self.rules = {
            "Git Security": {
                ".env": "CRITICAL: Secrets leak! Use a .gitignore file.",
                "node_modules": "WARNING: Don't upload dependencies. Use package.json instead.",
            },
            "Web Frontend": {
                "<style>": "TIP: Externalize CSS for better caching.",
                "onclick=": "TIP: Use JS Event Listeners instead of inline HTML attributes.",
                "document.write": "SECURITY: document.write is unsafe. Use .innerHTML or .textContent."
            },
            "Backend Logic": {
                "print(": "LOGGING: Swap print() for the 'logging' module in production.",
                "eval(": "DANGER: 'eval' is a massive security hole!",
                "TODO:": "REMINDER: You have an unfinished task here."
            }
        }

    def scan_project(self):
        """Feature 1: Automatically scan all files in the current folder"""
        print(f"{Colors.HEADER}🔍 Starting Project Scan...{Colors.ENDC}")
        files = [f for f in os.listdir('.') if os.path.isfile(f) and f != 'bot.py']
        
        total_issues = 0
        for file in files:
            total_issues += self.analyze_file(file)
            
        # Feature 2: Final Summary Report
        print(f"\n{Colors.BLUE}--- Final Report ---{Colors.ENDC}")
        if total_issues == 0:
            print(f"{Colors.GREEN}⭐ Perfect score! Your code is clean.{Colors.ENDC}")
        else:
            print(f"{Colors.WARNING}⚠️ Found {total_issues} potential issues to fix.{Colors.ENDC}")

    def analyze_file(self, file_path):
        issues_in_file = 0
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                content = f.read()
                print(f"\n📄 Checking: {file_path}")
                
                for category, checks in self.rules.items():
                    for trigger, advice in checks.items():
                        if trigger in content:
                            print(f"  {Colors.FAIL}[{category}]{Colors.ENDC} {advice}")
                            issues_in_file += 1
                
                if issues_in_file == 0:
                    print(f"  {Colors.GREEN}✅ Clean{Colors.ENDC}")
        except:
            pass # Skip binary files like images
        return issues_in_file

# --- Execution ---
bot = DevGuardian()
bot.scan_project()
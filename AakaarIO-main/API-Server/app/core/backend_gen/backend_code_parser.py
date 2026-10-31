import re
from typing import List, Dict


def parse_backend_files(gemini_response: str) -> List[Dict[str, str]]:
    """
    Splits Gemini response into a list of {filename, code} dicts.
    
    Gemini returns files separated by ---FILE_SEPARATOR---
    Each file starts with: // FILE: src/routes/tasks.ts
    
    Example output:
        [
            {"filename": "src/routes/tasks.ts", "code": "..."},
            {"filename": "prisma/schema.prisma", "code": "..."},
        ]
    """
    files = []

    # Split on the file separator
    raw_blocks = gemini_response.split('---FILE_SEPARATOR---')

    for block in raw_blocks:
        block = block.strip()
        if not block:
            continue

        # Extract filename from first line comment: // FILE: src/routes/tasks.ts
        filename_match = re.search(r'//\s*FILE:\s*(.+\.(ts|prisma|json|env))', block)
        if not filename_match:
            continue

        filename = filename_match.group(1).strip()

        # Strip markdown code fences (```typescript, ```ts, ```)
        code = re.sub(r'```(typescript|ts|prisma|json|)\n?', '', block)
        code = re.sub(r'```', '', code).strip()

        # Remove the // FILE: comment line from the code itself
        code_lines = code.split('\n')
        if code_lines and '// FILE:' in code_lines[0]:
            code_lines = code_lines[1:]
        code = '\n'.join(code_lines).strip()

        # Validate: must have at least 30 chars of real content
        if len(code) < 30:
            continue

        files.append({'filename': filename, 'code': code})
        print(f"  [Parser] Extracted: {filename} ({len(code)} chars)")

    return files


def validate_files(files: list) -> bool:
    """
    Returns True if we got at least 2 valid files.
    If False, the caller should retry Gemini.
    """
    return len(files) >= 2
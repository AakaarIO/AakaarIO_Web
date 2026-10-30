import re
from pathlib import Path

# Path to the guide file
GUIDE_PATH = Path(__file__).parent / 'backend-guide.md'

# Valid niches — must match exactly what frontend sends
VALID_NICHES = [
    'REST CRUD API',
    'Auth System',
    'Task Manager API',
    'E-commerce Backend',
    'Blog / CMS API',
]

def read_section(niche: str) -> str:
    """
    Reads the matching niche section from backend-guide.md.
    
    Example:
        read_section('REST CRUD API') 
        → returns the full REST CRUD API section as a string
    """
    content = GUIDE_PATH.read_text(encoding='utf-8')
    
    # Split on ## headings
    sections = re.split(r'^## ', content, flags=re.MULTILINE)
    
    for section in sections:
        if section.strip().startswith(niche):
            return section.strip()
    
    return ''
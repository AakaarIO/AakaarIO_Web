# app/core/frontend_gen/design_system_reader.py
# Purpose: Load the brand design system for a requested theme and return it
#          as prompt-ready text. Apple rules drive the light theme; xAI rules
#          drive the dark theme. See design_systems/README.md.

from pathlib import Path
from typing import Literal


Theme = Literal["light", "dark"]

SYSTEMS_DIR = Path(__file__).parent / "design_systems"

# theme -> filename in design_systems/
THEME_FILES: dict[str, str] = {
    "light": "apple-light.md",
    "dark": "xai-dark.md",
}

DEFAULT_THEME: Theme = "light"

VALID_THEMES = tuple(THEME_FILES.keys())


def normalize_theme(theme: str | None) -> str:
    """
    Map any incoming theme value onto a supported one.
    Unknown or missing values fall back to DEFAULT_THEME rather than raising —
    a bad theme string should never fail a generation request.
    """
    if not theme:
        return DEFAULT_THEME
    candidate = theme.strip().lower()
    return candidate if candidate in THEME_FILES else DEFAULT_THEME


def read_design_system(theme: str | None) -> str:
    """
    Return the full design-system markdown for the given theme, ready to paste
    into the Gemini prompt.

        read_design_system("dark")  -> the xAI dark-canvas rules
        read_design_system("light") -> the Apple light rules
        read_design_system(None)    -> the Apple light rules (default)
    """
    resolved = normalize_theme(theme)
    path = SYSTEMS_DIR / THEME_FILES[resolved]

    try:
        return path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        # Never crash a generation on a missing guide file — degrade to a
        # minimal instruction so the model still produces something on-theme.
        if resolved == "dark":
            return (
                "# Dark Theme\n"
                "Near-black canvas #0a0a0a, white text, white outline pill buttons "
                "(rounded-full, 1px rgba(255,255,255,0.25) border), 8px card radius, "
                "no shadows, font-weight 400 everywhere, negative letter-spacing on headings."
            )
        return (
            "# Light Theme\n"
            "White canvas #ffffff with #f5f5f7 alternating sections, #1d1d1f text, "
            "single accent #0066cc, pill-shaped primary buttons, 18px card radius, "
            "no shadows on chrome, 17px body text with -0.374px letter-spacing."
        )


def describe_theme(theme: str | None) -> dict:
    """Small metadata block for /health and API responses."""
    resolved = normalize_theme(theme)
    return {
        "theme": resolved,
        "source_file": THEME_FILES[resolved],
        "brand": "Apple" if resolved == "light" else "xAI",
    }

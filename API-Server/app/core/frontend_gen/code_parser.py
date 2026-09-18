# app/core/frontend_gen/code_parser.py
# Purpose: Strip ```jsx fences from Gemini's response and validate
#          the result is real, renderable JSX code.

import re  # re = regular expressions — used to find patterns in text


# Minimum character length for a "real" component
# Anything shorter is probably an error message, not real JSX
MIN_JSX_LENGTH = 100


def extract_jsx(raw_text: str) -> str | None:
    """
    Strips code fences from Gemini's raw response.

    Gemini wraps code in:  ```jsx ... ```
    Sometimes it uses:     ```tsx ... ```
    Sometimes it uses:     ```javascript ... ```

    We strip all of these and return just the code inside.

    Returns:
        Clean JSX string if successful.
        None if no code block was found at all.
    """

    # This pattern means:
    # ```          — literal backticks
    # (jsx|tsx|javascript|js)?  — optional language label
    # \s*          — any whitespace/newline after the label
    # (.*?)        — capture everything inside (our actual code)
    # ```          — closing backticks
    # re.DOTALL means "." matches newlines too (code spans multiple lines)
    pattern = r"```(?:jsx|tsx|javascript|js)?\s*(.*?)```"
    match = re.search(pattern, raw_text, re.DOTALL)

    if match:
        # .group(1) = the captured group inside the fences
        return match.group(1).strip()

    # No code fences found at all — return None so caller knows
    return None


def validate_jsx(code: str) -> bool:
    """
    Checks if the extracted code is genuinely usable JSX.

    Two checks:
    1. Long enough to be a real component (not an error message)
    2. Contains 'GeneratedComponent' (the iframe looks for this exact name)

    Returns:
        True  — code looks valid, safe to send to frontend
        False — code is too short or missing the component name
    """

    # Check 1: minimum length
    if len(code) < MIN_JSX_LENGTH:
        return False

    # Check 2: must have the exact component name the iframe expects
    if "GeneratedComponent" not in code:
        return False

    return True


def parse_gemini_response(raw_text: str) -> tuple[str | None, bool]:
    """
    Main function — combines extract + validate into one call.

    Returns a tuple of two values:
        (code, is_valid)

    Examples:
        ("function GeneratedComponent()...", True)   ← success
        ("function GeneratedComponent()...", False)  ← extracted but invalid
        (None, False)                                ← couldn't extract at all
    """

    code = extract_jsx(raw_text)

    # Could not find any code block
    if code is None:
        return None, False

    # Found code — now check if it's valid
    is_valid = validate_jsx(code)

    return code, is_valid
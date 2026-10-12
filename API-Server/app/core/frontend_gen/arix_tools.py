# app/core/frontend_gen/arix_tools.py
#
# The editor tools Arix may call. The model returns
#   "actions": [ {"tool": "<name>", "args": {...}}, ... ]
# and the browser runs them, in order, through the editor's real actions
# (app/editor/_components/studio/arix/arixTools.js — keep the two in sync).
#
# This file is the allow-list: unknown tools are dropped, ids must exist on
# the page, enum arguments must be one of the listed values, and the number
# of calls per reply is capped. The browser validates again before running.

from __future__ import annotations

from typing import Any

MAX_ACTIONS = 20

# name → (description for the model, {arg: spec})
#   spec: "ids" (existing element ids), "ids?" (optional ids — omitted means
#   the whole page), "str" (short text), "zoom" (number or "fit"), or a list
#   of allowed values.
TOOLS: dict[str, tuple[str, dict[str, Any]]] = {
    "select": ("Select elements so the user can see them", {"ids": "ids"}),
    "align": ("Align elements (one element aligns inside its frame)", {"ids": "ids", "to": ["left", "right", "center-h", "top", "bottom", "center-v"]}),
    "reorder": ("Change stacking order", {"ids": "ids", "to": ["front", "back", "forward", "backward"]}),
    "group": ("Group elements together", {"ids": "ids"}),
    "ungroup": ("Ungroup a group", {"ids": "ids"}),
    "duplicate": ("Duplicate elements", {"ids": "ids"}),
    "delete": ("Delete elements", {"ids": "ids"}),
    "autoLayout": ("Add auto layout (stack contents with even spacing)", {"ids": "ids"}),
    "insertTemplate": ("Insert a section template from the library by key", {"key": "str"}),
    "insertElement": ("Insert an element (shape, line, gradient, UI control) by key", {"key": "str"}),
    "addPage": ("Add a new page", {"name": "str"}),
    "switchPage": ("Go to a page by name", {"name": "str"}),
    "renamePage": ("Rename the current page", {"name": "str"}),
    "zoom": ("Zoom: 'fit' to show everything, or a number like 1 for 100%", {"to": "zoom"}),
    "theme": ("Switch the editor theme", {"to": ["light", "dark"]}),
    "mode": ("Switch editing mode", {"to": ["simple", "pro"]}),
    "openPanel": ("Open a side panel", {"panel": ["templates", "elements", "text", "brand", "uploads", "tools", "pages", "layers"]}),
    "closePanels": ("Close the side panels", {}),
    "setTool": ("Pick a drawing tool", {"name": ["move", "hand", "frame", "rect", "ellipse", "text", "connector"]}),
    "present": ("Play the frames as a clickable prototype", {}),
    "preview": ("Open the live preview", {}),
    "responsive": ("Show desktop / tablet / mobile side by side", {}),
    "exportCode": ("Download the design as React code (.zip)", {}),
    "reviewDesign": ("Run the design check (contrast, text overflow, out-of-frame, overlaps, small buttons, type scale) on these elements, or the whole page if no ids; reports findings", {"ids": "ids?"}),
    "fixDesign": ("Run the design check and auto-fix what is safe (contrast, overflow, out-of-frame, small buttons); reports what is left", {"ids": "ids?"}),
    "undo": ("Undo the last change", {}),
    "redo": ("Redo", {}),
}


def tools_prompt() -> str:
    """The tool list as it appears in Arix's system prompt."""
    lines = []
    for name, (desc, args) in TOOLS.items():
        parts = []
        for arg, spec in args.items():
            if spec == "ids":
                parts.append(f'"{arg}": ["<element id>", ...]')
            elif spec == "ids?":
                parts.append(f'"{arg}"?: ["<element id>", ...]')
            elif spec == "zoom":
                parts.append(f'"{arg}": "fit" | number')
            elif isinstance(spec, list):
                parts.append(f'"{arg}": ' + " | ".join(f'"{v}"' for v in spec))
            else:
                parts.append(f'"{arg}": "<text>"')
        lines.append(f"- {name} {{{', '.join(parts)}}} — {desc}")
    return "\n".join(lines)


def clean_actions(raw: Any, valid_ids: set[str]) -> list[dict]:
    """Keep only well-formed calls to known tools, with valid arguments."""
    out: list[dict] = []
    if not isinstance(raw, list):
        return out
    for call in raw[: MAX_ACTIONS * 2]:
        if not isinstance(call, dict):
            continue
        name = call.get("tool")
        if name not in TOOLS:
            continue
        given = call.get("args") if isinstance(call.get("args"), dict) else {}
        args: dict[str, Any] = {}
        ok = True
        for arg, spec in TOOLS[name][1].items():
            val = given.get(arg)
            if spec == "ids":
                ids = [str(i) for i in (val if isinstance(val, list) else [val] if val else []) if str(i) in valid_ids][:100]
                if not ids:
                    ok = False
                    break
                args[arg] = ids
            elif spec == "ids?":
                ids = [str(i) for i in (val if isinstance(val, list) else [val] if val else []) if str(i) in valid_ids][:200]
                if ids:
                    args[arg] = ids
            elif spec == "zoom":
                if val == "fit":
                    args[arg] = "fit"
                else:
                    try:
                        args[arg] = max(0.1, min(5.0, float(val)))
                    except (TypeError, ValueError):
                        ok = False
                        break
            elif isinstance(spec, list):
                if val not in spec:
                    ok = False
                    break
                args[arg] = val
            else:  # short text
                if not isinstance(val, str) or not val.strip():
                    if name == "addPage":  # name is optional for a new page
                        continue
                    ok = False
                    break
                args[arg] = val.strip()[:80]
        if ok:
            out.append({"tool": name, "args": args})
        if len(out) >= MAX_ACTIONS:
            break
    return out

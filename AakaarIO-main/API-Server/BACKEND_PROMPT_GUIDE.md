# Aakaario — Backend Agent Prompt Guide

## What This File Is For
This guide explains how the backend AI agent pipeline works
and how to edit backend-guide.md to change what Gemini generates.

---

## How The Pipeline Works

```
User description + Niche
        ↓
backend_guide_reader.py  →  reads matching ## section from backend-guide.md
        ↓
backend_prompt_builder.py → combines description + niche + guide section
        ↓
Gemini 2.5 Flash          → generates multiple TypeScript files
        ↓
backend_code_parser.py    → splits on ---FILE_SEPARATOR---, extracts files
        ↓
{files: [{filename, code}]} → returned to frontend FileExplorer
```

---

## The backend-guide.md File

**Location:** `app/core/backend_gen/backend-guide.md`

**Format:** Each niche is a ## heading followed by a paragraph.

**Rules:**
- The ## heading must exactly match the niche name sent by frontend
- Content is plain English, not code
- Aim for 150-250 words per section
- Mention: architecture pattern, models, routes, business rules

---

## How To Add a New Niche

Step 1 — Add section to backend-guide.md:

## My New Niche

Build a ... (150-250 word description)

Step 2 — Add to VALID_NICHES in backend_guide_reader.py:

VALID_NICHES = [
    ...
    "My New Niche",
]

---

## The Prompt Rules

| Rule | Why It Exists |
|---|---|
| No explanation text | Parser only handles code blocks |
| // FILE: comment on line 1 | Parser extracts filename from this |
| triple-backtick typescript block | Parser strips these fences |
| ---FILE_SEPARATOR--- between files | Parser splits on this exactly |
| C-S-R architecture | Controllers, Services, Repositories separation |
| No hardcoded secrets | process.env.JWT_SECRET always |
| try/catch everywhere | Production error handling |
| Minimum 4 files | Routes, controller, service, schema |

---

## Debugging Bad Output

**Too few files generated:**
Strengthen Rule 10 in prompt_builder.py:
Rule 10: You MUST generate AT LEAST 6 files: schema, repository, service, controller, route, and server entry point.

**Wrong architecture:**
Strengthen Rule 7:
Rule 7: STRICT C-S-R. Controllers touch ONLY req/res. Services contain ALL business logic. Repositories contain ONLY Prisma calls. Never mix these responsibilities.

**Missing FILE comment:**
Strengthen Rule 2:
Rule 2: Line 1 of EVERY file MUST be: // FILE: exact/path/filename.ts — no exceptions.

**Separator missing:**
Strengthen Rule 4:
Rule 4: Place ---FILE_SEPARATOR--- on its own line between EVERY pair of files. No exceptions.

---

## Valid Niches

- REST CRUD API
- Auth System
- Task Manager API
- E-commerce Backend
- Blog / CMS API
# app/agents/blueprint_agent.py
# DEPRECATED — superseded by the full Blueprint Agent in app/agents/blueprint/.
#
# The original single-call stub is kept only as a compatibility shim so older
# imports keep working. It now delegates to the real agent, which runs the six
# sub-modules (intent -> entities -> relationships -> API -> schema -> validate)
# and returns a schema-validated blueprint.
#
# New code should import from app.agents.blueprint.agent instead.

import warnings

from app.agents.blueprint.agent import run_blueprint_agent


async def create_blueprint(user_prompt: str) -> dict:
    """
    Deprecated. Returns a dict shaped like the original stub's output so
    existing callers keep working, built from the real blueprint.

    Prefer: `from app.agents.blueprint.agent import run_blueprint_agent`
    """
    warnings.warn(
        "create_blueprint() is deprecated; use "
        "app.agents.blueprint.agent.run_blueprint_agent() instead.",
        DeprecationWarning,
        stacklevel=2,
    )

    try:
        blueprint, _ = await run_blueprint_agent(user_prompt, persist=False)
    except Exception as e:
        return {"error": "Could not build blueprint", "detail": str(e)}

    return {
        "app_name": blueprint.app_name,
        "description": blueprint.description,
        "database_tables": [t.name for t in blueprint.db_tables],
        "api_endpoints": [f"{e.method} {e.path}" for e in blueprint.api_endpoints],
        "frontend_pages": [p.name for p in blueprint.pages],
        "features": [e.name for e in blueprint.entities if not e.is_join],
        "system_type": blueprint.system_type.value,
    }

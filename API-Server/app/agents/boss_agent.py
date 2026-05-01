from datetime import datetime
from ai.context_store import
ContextStore


class BossAgent:
    """
    Central orchestrator for the AI agent pipeline
    """

    def __init__(self):
        print("Boss Agent Initialized")
        self.context_store = ContextStore()

    def log_action(self, project_id: str, message: str) -> None:
        timestamp = datetime.utcnow()
        print(f"[{timestamp}] Project {project_id}: {message}")

    def execute_pipeline(self, project_id: str, blueprint: dict) -> None:
        """
        Start the pipeline execution
        """

        self.log_action(project_id, "Pipeline started")

        execution_order = self.determine_execution_order(blueprint)

        for agent in execution_order:
            self.dispatch_agent(project_id, agent, blueprint)

        self.log_action(project_id, "Pipeline completed")

    def determine_execution_order(self, blueprint: dict) -> list:
        """
        Decide which agents should run
        """

        agents = []

        if blueprint.get("backend_required"):
            agents.append("backend_agent")

        if blueprint.get("frontend_required"):
            agents.append("frontend_agent")

        return agents

    def dispatch_agent(self, project_id: str, agent_name: str, blueprint: dict) -> None:
        """
        Trigger agents based on execution order
        """

        self.log_action(project_id, f"Running {agent_name}")

        if agent_name == "backend_agent":
            print("Triggering Backend Generation Agent")

        elif agent_name == "frontend_agent":
            print("Triggering Frontend Generation Agent")

        # Example state update
        self.context_store.update_state(project_id,
        {
            "last_agent": agent_name,
            "status": "completed"
        })

        print(f"State updated: {state}")
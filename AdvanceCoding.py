import os
from typing import TypedDict, List, Annotated
import operator
from langgraph.graph import StateGraph, END
from langchain_openai import ChatOpenAI

# 1. Define the State (The memory of our agent)
class AgentState(TypedDict):
    code_content: str
    report: str
    is_valid: bool
    iterations: int

# 2. Initialize your "Fine-Tuned" or Specialized Model
# Replace 'gpt-4o' with your specific fine-tuned model ID
llm = ChatOpenAI(model="gpt-4o", temperature=0)

# --- Node 1: The Analyzer ---
def analyzer_node(state: AgentState):
    print("🤖 Agent is analyzing code logic...")
    prompt = f"Analyze this code for security and logic errors:\n\n{state['code_content']}"
    response = llm.invoke(prompt)
    return {
        "report": response.content, 
        "iterations": state.get("iterations", 0) + 1
    }

# --- Node 2: The Validator (The 'Self-Correction' step) ---
def validator_node(state: AgentState):
    print("⚖️ Agent is validating its own findings...")
    prompt = f"Review this audit report. Is it accurate and helpful? Answer ONLY 'YES' or 'NO':\n\n{state['report']}"
    response = llm.invoke(prompt)
    
    is_valid = "YES" in response.content.upper()
    return {"is_valid": is_valid}

# --- Logic: Should we loop or stop? ---
def should_continue(state: AgentState):
    if state["is_valid"] or state["iterations"] >= 3:
        return "end"
    return "retry"

# 3. Build the Graph
workflow = StateGraph(AgentState)

# Add our nodes
workflow.add_node("analyze", analyzer_node)
workflow.add_node("validate", validator_node)

# Connect them
workflow.set_entry_point("analyze")
workflow.add_edge("analyze", "validate")

# The "Brain" decision: If valid -> End. If not -> Analyze again.
workflow.add_conditional_edges(
    "validate",
    should_continue,
    {
        "retry": "analyze",
        "end": END
    }
)

# 4. Compile and Run
app = workflow.compile()

# Test it
test_code = "password = '123'; eval('print(password)')"
inputs = {"code_content": test_code, "iterations": 0}
result = app.invoke(inputs)

print("\n--- FINAL AUDIT REPORT ---")
print(result["report"])
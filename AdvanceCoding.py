import os
from typing import TypedDict
from dotenv import load_dotenv

# LangGraph and Google AI imports
from langgraph.graph import StateGraph, END
from langchain_google_genai import ChatGoogleGenerativeAI

# --- STEP 1: Secure API Key Loading ---
# Create a file named .env in the same folder and add: GOOGLE_API_KEY=your_key_here
load_dotenv() 
api_key = os.getenv("GOOGLE_API_KEY")

# --- STEP 2: State Definition ---
class AgentState(TypedDict):
    code_content: str
    report: str
    is_valid: bool
    iterations: int
    suggestions: str

# --- STEP 3: Initialize Gemini ---
llm = ChatGoogleGenerativeAI(
    model="gemini-1.5-flash", 
    google_api_key=api_key,
    temperature=0.1 # Low temperature for consistent code analysis
)

# --- STEP 4: Nodes (The "Brain" Steps) ---

def analyzer_node(state: AgentState):
    """Analyzes the code for mistakes."""
    print(f"🤖 [Iteration {state['iterations'] + 1}] Gemini is analyzing code...")
    
    prompt = f"""
    You are an expert Senior Developer. Audit this code:
    {state['code_content']}
    
    Focus on:
    1. Security (SQL Injection, Hardcoded passwords)
    2. Logic errors
    3. Performance
    
    Previous Feedback: {state.get('suggestions', 'None')}
    """
    
    response = llm.invoke(prompt)
    return {
        "report": response.content,
        "iterations": state["iterations"] + 1
    }

def validator_node(state: AgentState):
    """Critiques the report to ensure it's high quality."""
    print("⚖️ Gemini is checking the audit quality...")
    
    prompt = f"""
    Review this Audit Report:
    {state['report']}
    
    Is this report detailed and accurate? 
    If yes, reply with 'YES'. 
    If no, explain what is missing.
    """
    
    response = llm.invoke(prompt)
    is_valid = response.content.strip().upper().startswith("YES")
    
    return {
        "is_valid": is_valid,
        "suggestions": response.content if not is_valid else "None"
    }

# --- STEP 5: Conditional Logic ---
def should_continue(state: AgentState):
    if state["is_valid"] or state["iterations"] >= 3:
        return "end"
    print("🔄 Report not perfect. Retrying...")
    return "retry"

# --- STEP 6: Build the Graph ---
workflow = StateGraph(AgentState)

workflow.add_node("analyze", analyzer_node)
workflow.add_node("validate", validator_node)

workflow.set_entry_point("analyze")
workflow.add_edge("analyze", "validate")

workflow.add_conditional_edges(
    "validate",
    should_continue,
    {
        "retry": "analyze",
        "end": END
    }
)

app = workflow.compile()

# --- STEP 7: Run it ---
test_code = """
import sqlite3
user_id = input("Enter ID: ")
# Vulnerable to SQL Injection
query = "SELECT * FROM users WHERE id = " + user_id 
print(query)
"""

initial_state = {
    "code_content": test_code, 
    "iterations": 0, 
    "is_valid": False, 
    "suggestions": ""
}

final_output = app.invoke(initial_state)

print("\n" + "="*30)
print("🚀 FINAL GEMINI AUDIT REPORT")
print("="*30)
print(final_output["report"])
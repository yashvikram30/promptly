import json
import os

from dotenv import load_dotenv
from openai import OpenAI

import tools

load_dotenv()

# Gemini speaks the OpenAI "Chat Completions" format at this address,
# so the same openai library works with a different key and base_url.
client = OpenAI(
    api_key=os.environ["GEMINI_API_KEY"],
    base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
)
MODEL = "gemini-2.5-flash"
MAX_STEPS = 12

SYSTEM_PROMPT = """You are a website-building agent. You build static websites (HTML, CSS, JavaScript) by calling tools.

Rules:
1. Call list_files first, because the website may already exist. If it does, read the files you need before changing them.
2. Build with three files: index.html, style.css and script.js. Link the CSS and JS from index.html using relative paths.
3. Always send the complete file to write_file, never a fragment. A write replaces the whole file.
4. Do the work with tools. Never paste code into your reply.
5. After writing, read back index.html to check that it links the other two files correctly, and fix anything that is wrong.
6. Make the design clean and responsive, with no external libraries or images.
7. When you are finished, reply in at most 2 sentences saying what you built or changed.
"""

# Chat Completions shape: each tool is {"type": "function", "function": {...}}
TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read one file before editing it, or to check your work.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path, e.g. index.html"}
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Create a file, or replace it completely with new content. Use for index.html, style.css and script.js. Always send the full file.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path, e.g. index.html"},
                    "content": {"type": "string", "description": "The content inside the file"},
                },
                "required": ["path", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_files",
            "description": "See which files exist. Call this first when continuing an existing website.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
]


def run_tool(project_id: int, name: str, arguments: str) -> str:
    """Run one tool the model asked for. Always returns text."""
    try:
        args = json.loads(arguments or "{}")
    except json.JSONDecodeError:
        return "Error: arguments were not valid JSON"

    try:
        if name == "write_file":
            return tools.write_file(project_id, args["path"], args["content"])
        if name == "read_file":
            return tools.read_file(project_id, args["path"])
        if name == "list_files":
            return tools.list_files(project_id)
    except KeyError as missing:
        return f"Error: missing argument {missing}"
    return f"Error: unknown tool {name}"


def run_agent(project_id: int, user_message: str, history: list[dict] | None = None) -> str:
    
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages += history or []
    messages.append({"role": "user", "content": user_message})
    
    for step in range(MAX_STEPS):
        response = client.chat.completions.create(
            model=MODEL, messages=messages, tools=TOOLS
        )
        message = response.choices[0].message
        messages.append(message)

        if not message.tool_calls:
            return message.content or ""      # no tools requested: the model is done

        for call in message.tool_calls:
            result = run_tool(project_id, call.function.name, call.function.arguments)
            messages.append({
                "role": "tool",
                "tool_call_id": call.id,
                "content": result,
            })
    return "Stopped: reached the step limit."

LIMIT_MESSAGE = (
    "You've used today's token allowance, so I stopped here. Anything I already "
    "wrote is saved. The allowance resets at midnight UTC."
)


def stream_agent(
    project_id: int,
    user_message: str,
    history: list[dict] | None = None,
    token_budget: int | None = None,
):
    """Run the agent and yield events as they happen:
         {"type": "tool", "name", "path"}   before each tool runs
         {"type": "usage", "tokens"}         after each model call (tokens that call used)
         {"type": "reply", "text"}           the final answer
    token_budget: stop once this many tokens are used in this run. None means no limit.
    """
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages += history or []
    messages.append({"role": "user", "content": user_message})
    used = 0

    for step in range(MAX_STEPS):
        response = client.chat.completions.create(model=MODEL, messages=messages, tools=TOOLS)
        tokens = response.usage.total_tokens if response.usage else 0
        used += tokens
        yield {"type": "usage", "tokens": tokens}

        message = response.choices[0].message
        messages.append(message)

        if not message.tool_calls:
            yield {"type": "reply", "text": message.content or ""}
            return

        # Out of budget: stop before running more tools or making another model call.
        if token_budget is not None and used >= token_budget:
            yield {"type": "reply", "text": LIMIT_MESSAGE}
            return

        for call in message.tool_calls:
            args = json.loads(call.function.arguments or "{}")
            yield {"type": "tool", "name": call.function.name, "path": args.get("path", "")}
            result = run_tool(project_id, call.function.name, call.function.arguments)
            messages.append({"role": "tool", "tool_call_id": call.id, "content": result})

    yield {"type": "reply", "text": "Stopped: reached the step limit."}

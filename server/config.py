from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DB_PATH = ROOT / "server" / "data" / "nimbus.db"
KB_DIR = ROOT / "kb"
POLICY_FILE = ROOT / "policy" / "rules.yaml"
SKILLS_DIR = ROOT / "skills"

# Demo clock: fixed so the seeded world always looks "current"
NOW = datetime(2026, 12, 12, 10, 30, tzinfo=timezone.utc)

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1")
MODEL_REASONING = os.getenv("MODEL_REASONING", "openai/gpt-oss-120b")
MODEL_FAST = os.getenv("MODEL_FAST", "llama-3.1-8b-instant")

TRUEFORGE_URL = os.getenv("TRUEFORGE_URL", "http://localhost:8790")
PUBLIC_MCP_URL = os.getenv("PUBLIC_MCP_URL", "http://localhost:8000/tools/mcp")

# Human baseline used for the "time saved" figure (minutes per billing ticket)
HUMAN_BASELINE_MIN = 38

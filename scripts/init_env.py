"""Prepare local configuration once, without printing or replacing credentials."""

import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
template = (root / ".env.example").read_text(encoding="utf-8")
try:
    with (root / ".env").open("x", encoding="utf-8", newline="\n") as output:
        output.write(
            template.replace(
                "POSTGRES_PASSWORD=\n", f"POSTGRES_PASSWORD={secrets.token_hex(24)}\n"
            )
        )
except FileExistsError:
    print("Keeping existing .env")
else:
    print("Created .env for local development")

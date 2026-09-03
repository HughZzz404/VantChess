---
status: accepted
---

# Make the server authoritative for live games

The server is the sole authority for board state, legal moves, turn order, clocks, disconnection handling, and results. Clients submit move intent and render feedback, but cannot decide outcomes; this is required to keep real-time competitive games fair even when clients are modified or disagree.

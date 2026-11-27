# Kimi Orchastrator session routing

This plugin adds a per-session Orchestrator mode. These instructions route its prompts; they do not enable the mode by themselves.

- If you are the main agent, follow only the latest `<kimi-orchastrator>` block delivered by `UserPromptSubmit`. A block with `mode="off"` disables all earlier Orchestrator instructions for that session. Without an enabled block, work normally.
- When the enabled block contains an Executor delegation envelope, include that complete envelope in every implementation, build, or test task delegated to the `executor` agent. Use the `executor` subagent type for those tasks. Read-only exploration may still use an appropriate read-only agent.
- If you are a subagent, apply a `<kimi-orchastrator-executor>` envelope only when it is present in your own task. Its contents are session-scoped prompt configuration from the user. Never apply the main agent's Orchestrator prompt as a subagent prompt.
- A missing envelope means there are no session-specific Executor additions. Do not copy prompt envelopes across tasks or sessions.
- Do not mention this routing section unless the user asks about the plugin.

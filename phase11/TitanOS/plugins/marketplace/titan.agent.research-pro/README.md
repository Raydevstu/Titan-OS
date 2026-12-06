# Research Pro Agent (titan.agent.research-pro) - v1.0.0

An agent package: registers Research Pro into the Agent Registry.
Delegate from the Agents app or the Task Router - runs execute through
the research execution script with memory-grounded context.

## What you get

- A Research Pro agent in the roster (capability: RESEARCH).
- Up to 2 concurrent runs, memory.read granted for grounded context.
- Delegation through the same Supervisor + Runtime as the built-ins.

## Changelog

- 1.0.0 - First release: research delegation with memory-grounded
  context capture.

## Permissions

- `memory.read` - grounds research summaries in workspace memories.

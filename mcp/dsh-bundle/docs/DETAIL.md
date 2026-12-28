# Codefun MCP server

Connects this profile to the codefun.fr MCP endpoint.

The local stdio process forwards every MCP message to
`https://codefun.fr/mcp`. It reads the bearer token from
`CODEFUN_MCP_TOKEN`, or from `~/.config/codefun/mcp-token` when the variable
is not set. It reads no local data.

The command runs from the Codefun checkout at `/home/pascal/code/codefun`.

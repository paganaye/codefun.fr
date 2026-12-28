# Codefun MCP server

Connects this profile to the codefun.fr MCP endpoint.

The local stdio process forwards every MCP message to
`https://codefun.fr/mcp`. It reads a player bearer token from
`CODEFUN_TOKEN`, or from `~/.config/codefun/mcp-token` when the variable is
not set. MCP tools use the same account rights as the website: the token's
owner can edit their own games, not other players' games. It reads no local
data.

The command runs from the Codefun checkout at `/home/pascal/code/codefun`.

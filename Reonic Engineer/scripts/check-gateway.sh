#!/bin/sh
# Lists models through the Langfuse AI Gateway. Reads the key from .env, never prints it.
set -a; . ./.env; set +a
curl -s "${LANGFUSE_GATEWAY_HOST:-https://gateway.cloud.langfuse.com}/openai/v1/models" -H "Authorization: Bearer $LANGFUSE_GATEWAY_KEY" | head -c 600; echo

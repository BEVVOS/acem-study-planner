#!/usr/bin/with-contenv sh
# Options are written by the Supervisor to /data/options.json; data lives in /data.
export DATA_DIR=/data
export PORT=8099
exec node /app/server.js

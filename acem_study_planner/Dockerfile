FROM ghcr.io/home-assistant/base:3.24
LABEL io.hass.type="app" io.hass.version="0.6.0" io.hass.arch="amd64|aarch64"
RUN apk add --no-cache nodejs
WORKDIR /app
COPY app/ /app/
COPY run.sh /run.sh
RUN chmod a+x /run.sh
CMD [ "/run.sh" ]

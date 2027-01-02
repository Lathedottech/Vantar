# Egress proxy (C-004). Squid from the Alpine package repository, no cache, runs as user squid.
# Pin the base image by digest on the host before the first deploy (README, "Before deploy").
FROM alpine:3.22
RUN apk add --no-cache squid \
 && install -d -o squid -g squid /var/run/squid /var/cache/squid /var/log/squid /etc/squid/allowlist
COPY squid.conf /etc/squid/squid.conf
USER squid
EXPOSE 3128
ENTRYPOINT ["squid", "-N", "-f", "/etc/squid/squid.conf"]

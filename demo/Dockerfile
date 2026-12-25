# Демо для скриншотов: портал и мобильное приложение с вымышленными данными.
# Контекст сборки — корень репозитория. Подробно — demo/README.md.
FROM oven/bun:1.4.3 AS build
ARG POSTGREST=v12.2.12
RUN bun -e 'const r = await fetch(`https://github.com/PostgREST/postgrest/releases/download/${process.env.POSTGREST}/postgrest-${process.env.POSTGREST}-linux-static-x86-64.tar.xz`); if (!r.ok) throw new Error(String(r.status)); await Bun.write("/postgrest.tar.xz", r)'
WORKDIR /src
COPY apps/admin/package.json apps/admin/bun.lock apps/admin/
COPY apps/client/package.json apps/client/bun.lock apps/client/
RUN (cd apps/admin && bun install --frozen-lockfile) && (cd apps/client && bun install --frozen-lockfile)
COPY apps ./apps
COPY demo ./demo
# Правится копия (apps → site), сам код приложений демо не меняет.
RUN mv apps site && bun demo/prepare-source.ts site/admin admin && bun demo/prepare-source.ts site/client client
RUN bun demo/keys.ts /keys.json > /anon
ENV VITE_SUPABASE_URL=http://127.0.0.1:3000 VITE_APP_FORMAT=packages
RUN export VITE_SUPABASE_PUBLISHABLE_KEY="$(cat /anon)" && (cd site/admin && bun run build) && (cd site/client && bun run build)

FROM postgres:16-bookworm
COPY --from=build /postgrest.tar.xz /tmp/
RUN tar -xJf /tmp/postgrest.tar.xz -C /usr/local/bin postgrest && postgrest --version
COPY --from=oven/bun:1.4.3 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /srv
COPY db ./db
COPY demo ./demo
COPY --from=build /keys.json ./keys.json
COPY --from=build /src/site/admin/.output ./admin
COPY --from=build /src/site/client/.output ./client
# База собирается в образе: контейнеру остаётся наполнить её на сегодня.
# Том образа postgres (/var/lib/postgresql/data) не подходит — в слой не попал бы.
ENV PGDATA=/data/pg
RUN mkdir -p /data && chown postgres:postgres /data && chown postgres:postgres keys.json
USER postgres
# Без сети: свой localhost, чужой Postgres на сервере сборки не мешает.
RUN --network=none initdb -U postgres -A trust --locale=C.UTF-8 >/dev/null \
  && printf "listen_addresses = '127.0.0.1'\nfsync = off\nsynchronous_commit = off\nfull_page_writes = off\nmax_wal_size = 512MB\nshared_buffers = 128MB\n" >> $PGDATA/postgresql.conf \
  && pg_ctl -w -l /tmp/pg.log start && bash demo/build-db.sh postgres://postgres@127.0.0.1:5432 && pg_ctl -w -m fast stop
ENV DEMO_KEYS=/srv/keys.json DEMO_ADMIN=/srv/admin DEMO_CLIENT=/srv/client DEMO_POSTGREST=/usr/local/bin/postgrest NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=6 CMD bun -e 'process.exit((await fetch("http://127.0.0.1:3000/demo-health")).ok ? 0 : 1)' || exit 1
ENTRYPOINT ["bash", "demo/start.sh"]

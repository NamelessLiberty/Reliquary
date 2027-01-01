FROM oven/bun:alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS builder
WORKDIR /app

COPY reliquary.json ./
COPY --from=shared . /packages/shared
RUN rm -rf /packages/shared/node_modules
COPY --from=hephaestus . /packages/hephaestus
RUN rm -rf /packages/hephaestus/node_modules /packages/hephaestus/.git
COPY --from=eleuthia-lib . /packages/eleuthia-lib
COPY --from=akaromi-lib . /packages/akaromi-lib
COPY --from=amadeus-lib . /packages/amadeus-lib
COPY --from=apertune-lib . /packages/apertune-lib
COPY --from=astra-lib . /packages/astra-lib
COPY --from=borealis-lib . /packages/borealis-lib
COPY --from=kiroshi-lib . /packages/kiroshi-lib
COPY --from=lynx-lib . /packages/lynx-lib
COPY --from=minerva-lib . /packages/minerva-lib
COPY --from=nyxis-lib . /packages/nyxis-lib
COPY --from=spica-lib . /packages/spica-lib
COPY --from=vex-lib . /packages/vex-lib
COPY Lib ./Lib
COPY Elysia/package.json ./Elysia/
COPY Next/package.json ./Next/

# Note: package.json dependencies are rewritten to file:/packages/* above without lockfiles copied, so --frozen-lockfile is not applied here.
RUN --mount=type=cache,target=/root/.bun/install/cache apk add --no-cache git && bun -e "\
const p = await Bun.file('Elysia/package.json').json(); \
p.dependencies['@namelessliberty/shared'] = 'file:/packages/shared'; \
await Bun.write('Elysia/package.json', JSON.stringify(p, null, 2)); \
const n = await Bun.file('Next/package.json').json(); \
n.dependencies['@NamelessLiberty/hephaestus'] = 'file:/packages/hephaestus'; \
n.dependencies['@NamelessLiberty/reliquary-lib'] = 'file:/app/Lib'; \
for (const app of ['eleuthia','akaromi','amadeus','apertune','astra','borealis','kiroshi','lynx','minerva','nyxis','spica','vex']) { \
  n.dependencies['@NamelessLiberty/' + app + '-lib'] = 'file:/packages/' + app + '-lib'; \
} \
await Bun.write('Next/package.json', JSON.stringify(n, null, 2));" && bun install --cwd Elysia && bun install --cwd Next

COPY Elysia ./Elysia
COPY Next ./Next

ENV NODE_ENV=production
ENV BUN_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run --cwd Elysia build
RUN --mount=type=cache,id=reliquary-next-cache,target=/app/Next/.next/cache bun run --cwd Next build

FROM oven/bun:alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS runner
WORKDIR /app/Next
ENV NODE_ENV=production
ENV BUN_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=builder /app/reliquary.json ../
COPY --from=builder /app/Elysia/server ../Elysia/server
COPY --from=builder /app/Next/.next/standalone ./
COPY --from=builder /app/Next/.next/static ./.next/static
COPY --from=builder /app/Next/public ./public

EXPOSE 10010 11010
CMD ["bun", "-e", "const elysia = Bun.spawn(['../Elysia/server'], { stdout: 'inherit', stderr: 'inherit' }); const next = Bun.spawn(['bun', 'server.js'], { env: { ...Bun.env, PORT: '10010' }, stdout: 'inherit', stderr: 'inherit' }); const stop = () => { elysia.kill(); next.kill(); }; process.on('SIGINT', stop); process.on('SIGTERM', stop); const code = await Promise.race([elysia.exited, next.exited]); stop(); process.exit(code);"]

# One executable with the API (:4000 inside) and the web app (:3000 exposed); see
# apps/api/src/main.ts. Build from the repository root: docker build -t chordtune .

FROM oven/bun:1.5.0 AS build
# The address installed apps call; without it the image carries no mobile bundle.
ARG PUBLIC_URL
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile
RUN cd apps/web && bunx next build \
  && cp -r public .next/standalone/apps/web/ \
  && cp -r .next/static .next/standalone/apps/web/.next/ \
  && mv .next/standalone /standalone
# The Capacitor bundle of this commit, which installed apps take as a live update.
RUN if [ -n "$PUBLIC_URL" ]; then \
    cd apps/web && BUILD_TARGET=capacitor NEXT_PUBLIC_API_URL="$PUBLIC_URL" bunx next build \
    && bun ../../scripts/mobile-bundle.ts /standalone/apps/web/public; \
  fi
RUN rm -rf apps/web/.next && mkdir apps/web/.next && mv /standalone apps/web/.next/standalone \
  && bun run --cwd apps/api build:bin

# Only glibc, certificates and time zones; no shell, Bun, Node or node_modules.
FROM gcr.io/distroless/base-nossl-debian12:nonroot
COPY --from=build /repo/apps/api/dist/chordtune /chordtune
ENV NODE_ENV=production
EXPOSE 3000
ENTRYPOINT ["/chordtune"]

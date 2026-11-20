# The production image: the Next.js server plus the Python floor plan reader it shells out to
# (src/features/plan-vectorizer). Built and run by Cloud Run; to try it locally:
#   docker build -t spatial-studio . && docker run --rm -p 8080:8080 spatial-studio

# ---- 1. Install node modules ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
# No git hooks inside the image
ENV HUSKY=0
COPY package.json package-lock.json ./
RUN npm ci

# ---- 2. Build the app (output: "standalone" in next.config.ts) ----
FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build

# ---- 3. Runtime: Python for the reader, with the node binary copied in ----
FROM python:3.13-slim-bookworm AS run
COPY --from=deps /usr/local/bin/node /usr/local/bin/node

# The reader's packages, then load OCR once so its models are in the image, not fetched per request
COPY src/features/plan-vectorizer/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && rm /tmp/requirements.txt \
    && python -c "import cv2; from rapidocr import RapidOCR; RapidOCR()"

WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080 \
    PLAN_VECTORIZER_PYTHON=/usr/local/bin/python

# The standalone server leaves out static files and anything it can't trace, so copy those in
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY src/features/plan-vectorizer/vectorize.py ./src/features/plan-vectorizer/vectorize.py

# Don't run as root
RUN useradd --system --create-home app
USER app

EXPOSE 8080
CMD ["node", "server.js"]

FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-spa \
      libreoffice-writer libreoffice-calc libreoffice-impress fonts-liberation \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0700 /var/lib/photos/document-jobs
COPY infrastructure/documents/render.mjs /opt/documents/render.mjs
USER node
CMD ["node", "/opt/documents/render.mjs"]

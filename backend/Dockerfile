FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/backend

WORKDIR /app

COPY backend/rag/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && rm -f /tmp/requirements.txt

COPY backend /app/backend
COPY data/handoff/current /app/data/handoff/current

RUN mkdir -p /app/backend/rag/storage /app/backend/rag/chroma_db

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/api/health')" || exit 1

CMD ["python", "-m", "uvicorn", "rag.web.app:app", "--host", "0.0.0.0", "--port", "8001"]

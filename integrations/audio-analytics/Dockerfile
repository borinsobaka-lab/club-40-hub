# Сервис «Аудиоаналитика»: приём записей и разбор смен. Контекст сборки —
# корень монорепозитория (Coolify: Base Directory «/», Dockerfile Location
# «/integrations/audio-analytics/Dockerfile», Watch Paths
# «integrations/audio-analytics/**»). Тома не нужны: данные — в базе портала,
# файлы — в R2.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PYTHONUNBUFFERED=1
COPY integrations/audio-analytics/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY integrations/audio-analytics/app ./app
# Модель поиска речи — в образ: разбор не должен зависеть от GitHub.
RUN python -c "from app.pipeline.vad import download_model; download_model()"
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:3000/health', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "3000", "--timeout-graceful-shutdown", "10"]

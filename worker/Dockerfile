FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DENO_INSTALL=/usr/local

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl unzip \
    && rm -rf /var/lib/apt/lists/*

# yt-dlp needs its EJS challenge solver and a supported JavaScript runtime
# for current YouTube extraction. Deno is the recommended runtime.
RUN curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh -s -- -y

WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py ./main.py
COPY test_main.py ./test_main.py
RUN python -m py_compile main.py test_main.py \
    && python -m unittest -v test_main \
    && rm -f test_main.py

ENV PORT=9000
EXPOSE 9000
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-9000} --proxy-headers"]

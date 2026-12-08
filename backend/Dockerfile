FROM python:3.12-slim
WORKDIR /app
RUN adduser --disabled-password --gecos '' --uid 10001 evolt
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
COPY migrations migrations
COPY alembic.ini .
USER evolt
CMD ["python", "-m", "app.docker_start"]

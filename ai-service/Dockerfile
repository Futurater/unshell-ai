FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements-runtime.txt .
RUN pip install --no-cache-dir -r requirements-runtime.txt && useradd --create-home analyst
COPY main.py .
COPY ai ./ai
COPY graph ./graph
COPY agent ./agent
USER analyst
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000","--no-access-log"]

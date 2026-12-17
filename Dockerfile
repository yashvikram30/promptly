FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app

# Install dependencies first so rebuilds are fast when only code changes.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Backend code only (the web/ app is deployed separately on Vercel).
COPY main.py auth.py agent.py tools.py db.py deploy.py review.py ./

RUN useradd --create-home appuser
USER appuser

# Cloud Run (and most hosts) tell the app which port to use through $PORT.
ENV PORT=8080
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]

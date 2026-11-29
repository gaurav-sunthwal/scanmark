FROM python:3.11-slim

RUN useradd -m -u 1000 user
USER user
WORKDIR /app
ENV PATH="/home/user/.local/bin:$PATH"

COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=user . .
# Bake the face models into the image so cold starts don't download them.
RUN python -c "import face_engine; face_engine.load_models()"

ENV PORT=8080
EXPOSE 8080
CMD ["python", "main.py"]
